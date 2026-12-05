//! Claude Code's own login under an Account: whether it has one, and logging in. Claude Code keeps
//! the login in the Account's config dir, so Loom only asks it and lets it log in.

use std::path::PathBuf;
use std::process::Stdio;
use std::time::Duration;

use serde::Serialize;
use serde_json::Value;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::sync::mpsc;

use super::process::command;

/// Where Claude Code is, and the config dir of the Account it runs under. None leaves Loom's own
/// environment.
#[derive(Debug, Clone)]
pub struct Cli {
    pub program: String,
    pub script: Option<String>,
    pub config_dir: Option<PathBuf>,
}

impl Cli {
    fn command(&self, arguments: &[&str]) -> tokio::process::Command {
        let mut command = command(&self.program, self.config_dir.as_deref());
        command.args(&self.script).args(arguments);
        command
    }
}

/// What Claude Code says of the login in an Account's config dir.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Status {
    pub logged_in: bool,
    pub email: Option<String>,
    /// The Claude subscription, such as `max`, when the login is one.
    pub plan: Option<String>,
    /// When the login runs out and the user must log in again.
    pub expires_at: Option<laravel::time::Timestamp>,
}

pub fn parse_status(status: &Value) -> Status {
    let text = |value: &Value| value.as_str().filter(|text| !text.is_empty()).map(str::to_owned);

    Status {
        logged_in: status["loggedIn"].as_bool().unwrap_or(false),
        email: text(&status["email"]),
        plan: text(&status["subscriptionType"]),
        expires_at: status["loginExpiresAt"]
            .as_str()
            .and_then(|at| at.parse::<laravel::time::Timestamp>().ok()),
    }
}

/// Asks Claude Code whether it has a login. None when it gave no answer Loom could read.
pub async fn status(cli: &Cli) -> Option<Status> {
    let mut command = cli.command(&["auth", "status", "--json"]);
    command.stdin(Stdio::null());

    // Claude Code exits with an error when it has no login, and says so all the same.
    let output = tokio::time::timeout(Duration::from_secs(30), command.output())
        .await
        .ok()?
        .ok()?;

    serde_json::from_slice::<Value>(&output.stdout)
        .ok()
        .map(|status| parse_status(&status))
}

/// What a login under way has to say.
#[derive(Debug, Clone, PartialEq)]
pub enum LoginEvent {
    /// The page the user logs in at. Claude Code opens it in the browser itself.
    Url(String),
    /// Claude Code is done: logged in, or why not.
    Finished(Result<(), String>),
}

/// `claude auth login` under way. Dropping it ends the login.
pub struct Login {
    codes: mpsc::UnboundedSender<String>,
}

impl Login {
    /// Starts logging in. Claude Code opens the browser and hears back from it by itself; where
    /// the browser can't reach it, the page shows a code for the user to paste instead.
    pub fn start(cli: &Cli) -> std::io::Result<(Self, mpsc::UnboundedReceiver<LoginEvent>)> {
        let mut child = cli.command(&["auth", "login"]).spawn()?;
        let mut stdin = child.stdin.take().expect("stdin is piped");
        let mut stdout = child.stdout.take().expect("stdout is piped");
        let mut stderr = child.stderr.take().expect("stderr is piped");

        let (codes, mut pasted) = mpsc::unbounded_channel::<String>();
        let (events, received) = mpsc::unbounded_channel();

        let complaint = tokio::spawn(async move {
            let mut written = String::new();
            let _ = stderr.read_to_string(&mut written).await;
            written
        });

        tokio::spawn(async move {
            let mut printed = String::new();
            let mut buffer = [0_u8; 1024];
            let mut reading = true;
            let mut url_found = false;

            let exit = loop {
                tokio::select! {
                    read = stdout.read(&mut buffer), if reading => match read {
                        Ok(0) | Err(_) => reading = false,
                        Ok(read) => {
                            printed.push_str(&String::from_utf8_lossy(&buffer[..read]));

                            if !url_found && let Some(url) = login_url(&printed) {
                                url_found = true;
                                let _ = events.send(LoginEvent::Url(url));
                            }
                        }
                    },
                    code = pasted.recv() => match code {
                        Some(code) => {
                            let _ = stdin.write_all(format!("{}\n", code.trim()).as_bytes()).await;
                            let _ = stdin.flush().await;
                        }
                        None => break None,
                    },
                    status = child.wait() => break status.ok(),
                }
            };

            let Some(exit) = exit else {
                let _ = child.kill().await;
                return;
            };

            let outcome = if exit.success() {
                Ok(())
            } else {
                let written = tokio::time::timeout(Duration::from_secs(5), complaint)
                    .await
                    .ok()
                    .and_then(Result::ok)
                    .unwrap_or_default();

                Err(written
                    .lines()
                    .map(str::trim)
                    .rfind(|line| !line.is_empty())
                    .unwrap_or("Claude Code couldn't log in.")
                    .to_owned())
            };

            let _ = events.send(LoginEvent::Finished(outcome));
        });

        Ok((Self { codes }, received))
    }

    /// Hands Claude Code the code the login page showed.
    pub fn paste(&self, code: &str) {
        let _ = self.codes.send(code.to_owned());
    }
}

/// The login page in what `claude auth login` printed. Claude Code may wrap it in a terminal
/// hyperlink, whose first part is the address itself.
pub fn login_url(printed: &str) -> Option<String> {
    let start = printed.find("https://")?;
    let url: String = printed[start..]
        .chars()
        .take_while(|character| !character.is_whitespace() && !character.is_control())
        .collect();

    // Until its line is complete, the address may still be arriving.
    printed[start + url.len()..].chars().next().map(|_| url)
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn a_status_names_the_login_and_when_it_runs_out() {
        let status = parse_status(&json!({
            "loggedIn": true,
            "authMethod": "claude.ai",
            "email": "me@example.test",
            "subscriptionType": "max",
            "loginExpiresAt": "2027-01-01T17:10:43.167Z",
        }));

        assert!(status.logged_in);
        assert_eq!(status.email.as_deref(), Some("me@example.test"));
        assert_eq!(status.plan.as_deref(), Some("max"));
        assert_eq!(status.expires_at.map(|at| at.as_second()), Some(1_798_823_443));
    }

    #[test]
    fn no_login_reads_as_logged_out() {
        assert!(!parse_status(&json!({ "loggedIn": false, "authMethod": "none" })).logged_in);
    }

    #[test]
    fn the_login_page_is_read_from_plain_text_or_a_hyperlink() {
        let url = "https://claude.ai/oauth/authorize?code=true&state=abc";

        assert_eq!(
            login_url(&format!(
                "Opening browser to sign in…\nIf the browser didn't open, visit:\n{url}\n"
            )),
            Some(url.to_owned())
        );
        assert_eq!(
            login_url(&format!("visit:\n\x1b]8;;{url}\x07{url}\x1b]8;;\x07\n")),
            Some(url.to_owned())
        );
    }

    #[test]
    fn a_login_page_still_arriving_is_not_read_yet() {
        assert_eq!(login_url("visit:\nhttps://claude.ai/oauth/auth"), None);
    }
}
