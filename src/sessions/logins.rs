//! Each Profile's login: what Claude Code last said of it, what Anthropic made of it during a turn,
//! and logging in from Loom so the user never has to go to a terminal for it.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use laravel::container::singleton;
use serde::Serialize;

use super::SessionHub;
use crate::claude::auth::{self, Cli, LoginEvent};
use crate::config::loom::Loom;
use crate::models::Profile;

/// How long an answer about a login stands before a page asks Claude Code again, so a login made
/// in a terminal shows up by itself.
const FRESH_FOR: Duration = Duration::from_secs(60);

pub mod state {
    /// Claude Code hasn't said yet.
    pub const UNKNOWN: &str = "unknown";
    pub const LOGGED_IN: &str = "logged_in";
    pub const LOGGED_OUT: &str = "logged_out";
    /// The user is logging in from Loom right now.
    pub const LOGGING_IN: &str = "logging_in";
}

/// What a page shows of a Profile's login.
#[derive(Debug, Clone, Serialize)]
pub struct Login {
    pub state: &'static str,
    pub email: Option<String>,
    pub plan: Option<String>,
    pub expires_at: Option<laravel::time::Timestamp>,
    /// The page the user logs in at, while logging in.
    pub url: Option<String>,
    /// Why the last login from Loom failed, until the user tries again or lets it be.
    pub failure: Option<String>,
}

#[derive(Default)]
struct Known {
    status: Option<auth::Status>,
    asked_at: Option<Instant>,
    /// Anthropic refused the login during a turn, whatever the config dir holds.
    refused: bool,
    logging_in: Option<LoggingIn>,
    failure: Option<String>,
    /// Counts the logins started, so what an abandoned one says later is ignored.
    attempt: u64,
}

struct LoggingIn {
    login: auth::Login,
    attempt: u64,
    url: Option<String>,
}

pub struct Logins {
    profiles: Mutex<HashMap<Option<i64>, Known>>,
}

#[singleton]
async fn logins() -> laravel::Result<Logins> {
    Ok(Logins {
        profiles: Mutex::default(),
    })
}

impl Logins {
    /// A Profile's login, as far as Loom knows. With no Profile, the login of whatever config
    /// dir Loom was started with.
    pub fn login(&self, profile_id: Option<i64>) -> Login {
        let profiles = self.profiles.lock().expect("logins");
        let Some(known) = profiles.get(&profile_id) else {
            return Login {
                state: state::UNKNOWN,
                email: None,
                plan: None,
                expires_at: None,
                url: None,
                failure: None,
            };
        };

        let state = match (&known.logging_in, &known.status) {
            (Some(_), _) => state::LOGGING_IN,
            _ if known.refused => state::LOGGED_OUT,
            (None, None) => state::UNKNOWN,
            (None, Some(status)) => {
                let expired = status.expires_at.is_some_and(|at| at <= laravel::now().timestamp());

                if status.logged_in && !expired {
                    state::LOGGED_IN
                } else {
                    state::LOGGED_OUT
                }
            }
        };
        let status = known.status.as_ref();

        Login {
            state,
            email: status.and_then(|status| status.email.clone()),
            plan: status.and_then(|status| status.plan.clone()),
            expires_at: status.and_then(|status| status.expires_at),
            url: known.logging_in.as_ref().and_then(|logging_in| logging_in.url.clone()),
            failure: known.failure.clone(),
        }
    }

    /// Asks Claude Code about a Profile's login in the background, unless it answered a moment
    /// ago. Pages hear when the answer is in.
    pub fn ask(&self, profile: Option<&Profile>) {
        let profile_id = profile.map(|profile| profile.id);
        let ask = {
            let mut profiles = self.profiles.lock().expect("logins");
            let known = profiles.entry(profile_id).or_default();
            let stale = known.asked_at.is_none_or(|at| at.elapsed() >= FRESH_FOR);

            if stale {
                known.asked_at = Some(Instant::now());
            }

            stale && known.logging_in.is_none()
        };

        if ask {
            let cli = cli(profile);
            laravel::task::spawn(async move { ask_claude_code(profile_id, &cli).await });
        }
    }

    /// Starts logging Claude Code in under the Profile. Claude Code opens the browser itself.
    pub fn log_in(&self, profile: &Profile) -> laravel::Result<()> {
        let profile_id = Some(profile.id);
        let (login, mut events) = auth::Login::start(&cli(Some(profile)))?;

        let attempt = {
            let mut profiles = self.profiles.lock().expect("logins");
            let known = profiles.entry(profile_id).or_default();
            known.attempt += 1;
            known.failure = None;
            // Replacing a login under way ends it.
            known.logging_in = Some(LoggingIn {
                login,
                attempt: known.attempt,
                url: None,
            });
            known.attempt
        };

        let cli = cli(Some(profile));

        laravel::task::spawn(async move {
            while let Some(event) = events.recv().await {
                let Ok(logins) = laravel::resolve::<Logins>().await else {
                    return;
                };

                let finished = logins.heard(profile_id, attempt, event);

                if finished {
                    ask_claude_code(profile_id, &cli).await;
                }

                announce(profile_id).await;
            }
        });

        Ok(())
    }

    /// Hands Claude Code the code the login page showed. Says whether a login was under way to
    /// take it.
    pub fn paste(&self, profile_id: Option<i64>, code: &str) -> bool {
        let profiles = self.profiles.lock().expect("logins");
        let logging_in = profiles.get(&profile_id).and_then(|known| known.logging_in.as_ref());

        if let Some(logging_in) = logging_in {
            logging_in.login.paste(code);
        }

        logging_in.is_some()
    }

    /// Ends a login under way, and lets go of why the last one failed.
    pub fn cancel(&self, profile_id: Option<i64>) {
        if let Some(known) = self.profiles.lock().expect("logins").get_mut(&profile_id) {
            known.logging_in = None;
            known.failure = None;
        }
    }

    /// Anthropic refused the Profile's login during a turn.
    pub fn refused(&self, profile_id: Option<i64>) {
        self.profiles
            .lock()
            .expect("logins")
            .entry(profile_id)
            .or_default()
            .refused = true;
    }

    /// A turn went through under the Profile, so its login works, wherever it came from.
    pub fn accepted(&self, profile_id: Option<i64>) -> bool {
        self.profiles
            .lock()
            .expect("logins")
            .get_mut(&profile_id)
            .is_some_and(|known| std::mem::replace(&mut known.refused, false))
    }

    /// Takes in what a login under way said. Says whether it has finished.
    fn heard(&self, profile_id: Option<i64>, attempt: u64, event: LoginEvent) -> bool {
        let mut profiles = self.profiles.lock().expect("logins");
        let Some(known) = profiles.get_mut(&profile_id) else {
            return false;
        };
        let Some(logging_in) = known
            .logging_in
            .as_mut()
            .filter(|logging_in| logging_in.attempt == attempt)
        else {
            return false;
        };

        match event {
            LoginEvent::Url(url) => {
                logging_in.url = Some(url);
                false
            }
            LoginEvent::Finished(outcome) => {
                known.logging_in = None;

                match outcome {
                    Ok(()) => known.refused = false,
                    Err(failure) => known.failure = Some(failure),
                }

                true
            }
        }
    }

    fn record(&self, profile_id: Option<i64>, status: auth::Status) {
        let mut profiles = self.profiles.lock().expect("logins");
        let known = profiles.entry(profile_id).or_default();

        // Only a new login, made since a turn was refused, can be one Anthropic accepts again.
        if status.logged_in && known.status.as_ref() != Some(&status) && known.status.is_some() {
            known.refused = false;
        }

        known.status = Some(status);
    }
}

fn cli(profile: Option<&Profile>) -> Cli {
    let config = laravel::config();
    let loom = config.section::<Loom>();

    Cli {
        program: loom.claude_bin.clone(),
        script: loom.claude_script.clone(),
        config_dir: profile.map(|profile| profile.config_dir.clone().into()),
    }
}

async fn ask_claude_code(profile_id: Option<i64>, cli: &Cli) {
    let Some(status) = auth::status(cli).await else {
        return;
    };

    if let Ok(logins) = laravel::resolve::<Logins>().await {
        logins.record(profile_id, status);
        announce(profile_id).await;
    }
}

async fn announce(profile_id: Option<i64>) {
    if let Ok(hub) = laravel::resolve::<SessionHub>().await {
        hub.changed("profiles", profile_id.unwrap_or(0), super::owner_of(profile_id).await);
    }
}
