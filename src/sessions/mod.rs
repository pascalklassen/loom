//! Runs Sessions: owns every Claude Code process, records what happens as the Transcript, and
//! tells open pages about it.

mod changes;
pub mod logins;
mod pump;

pub use logins::Logins;
pub use pump::shown;

use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex};

use laravel::config::server::Server;
use laravel::container::singleton;
use laravel::model::{create, update};
use laravel::prelude::*;
use serde::Serialize;
use serde_json::{Value, json};
use tokio::sync::broadcast;

use crate::claude::{Claude, Launch, protocol};
use crate::config::loom::Loom;
use crate::factory::{handoffs, links};
use crate::models::session::{REASONING_LEVELS, kind, state};
use crate::models::waiting_point::{self, status};
use crate::models::{ChangedFile, Profile, Project, Session, TranscriptEvent, User, WaitingPoint};

/// One entry of a Session's live stream: a stored Transcript event, or (without a `seq`) something
/// passing that is never replayed, such as text still being written.
#[derive(Clone, Debug, Serialize)]
pub struct StreamItem {
    pub seq: Option<i64>,
    pub kind: String,
    pub data: Value,
    pub at: Value,
}

/// Says that something a page may be showing has changed, so the page can ask again.
#[derive(Clone, Debug, Serialize)]
pub struct Changed {
    pub topic: &'static str,
    pub id: i64,
    /// Whose work changed, or none when every User may see it, as with Projects and Releases.
    #[serde(skip)]
    pub user_id: Option<i64>,
}

impl Changed {
    pub fn is_for(&self, user_id: i64) -> bool {
        self.user_id.is_none_or(|owner| owner == user_id)
    }
}

#[derive(Clone, Debug, Default, Serialize)]
pub struct ClaudeInfo {
    pub version: Option<String>,
    pub models: Vec<ModelOption>,
    pub commands: Vec<CommandOption>,
}

#[derive(Clone, Debug, Serialize)]
pub struct ModelOption {
    pub value: String,
    pub label: String,
    /// The Reasoning levels the model supports, from least to most. Empty when it has none.
    pub reasoning_levels: Vec<String>,
    /// An older or secondary model, offered behind "More models".
    pub more: bool,
}

#[derive(Clone, Debug, Serialize)]
pub struct CommandOption {
    pub name: String,
    pub description: String,
}

/// What Loom last heard of a Profile's Usage limit, as pages show it.
#[derive(Clone, Debug, Default, Serialize)]
pub struct Usage {
    pub windows: Vec<ShownWindow>,
    pub on_credits: bool,
}

#[derive(Clone, Debug, Serialize)]
pub struct ShownWindow {
    pub kind: String,
    pub used: f64,
    pub resets_at: Option<laravel::time::Timestamp>,
    pub reached: bool,
}

#[derive(Default)]
struct UsageState {
    windows: Vec<protocol::UsageWindow>,
    on_credits: bool,
    /// When the window that put the Profile on Usage credits resets, in Unix seconds.
    credits_until: Option<i64>,
    asked: bool,
    /// How far the window Usage estimates count in has moved since the last sample.
    risen: f64,
    /// What Sessions have spent since the last sample, and each Session's running total.
    spent: f64,
    totals: HashMap<i64, f64>,
}

/// How far a window moved while Claude Code spent `cost_usd` under a Profile.
pub(crate) struct Sample {
    pub profile_id: Option<i64>,
    pub window: String,
    pub percent: f64,
    pub cost_usd: f64,
}

impl UsageState {
    /// Usage estimates count in the 5-hour window, or the Weekly limit for a Profile without one.
    fn estimated_window(&self) -> &'static str {
        let known = |kind: &str| self.windows.iter().any(|window| window.kind == kind);

        if known("seven_day") && !known("five_hour") {
            "seven_day"
        } else {
            "five_hour"
        }
    }
}

pub struct NewSession {
    /// The User whose work the Session is.
    pub user_id: i64,
    pub project_id: Option<i64>,
    pub effort_id: Option<i64>,
    pub ticket_id: Option<i64>,
    pub map_id: Option<i64>,
    pub decision_id: Option<i64>,
    pub kind: &'static str,
    pub title: String,
    pub cwd: String,
    pub permission_mode: String,
    pub model: Option<String>,
    pub reasoning_level: Option<String>,
}

/// The user's response to a Waiting point.
pub enum Answer {
    Allow,
    /// Allow, and stop asking for calls like this one for the rest of the Session.
    AllowAlways,
    Deny(Option<String>),
    /// Answers to Claude Code's own question, keyed by question text.
    Question(HashMap<String, String>),
    /// Answers to a Question round, one per question in order.
    Round(Vec<RoundAnswer>),
    /// None of an Architecture scan's Deepening opportunities, with what to scan for instead.
    NoneOfThese(String),
    /// The Architecture scan's Deepening opportunity at this 1-based position, to grill.
    Carry(usize),
}

pub struct RoundAnswer {
    pub accepted: bool,
    pub answer: String,
}

pub struct SessionHub {
    live: Mutex<HashMap<i64, Arc<Claude>>>,
    streams: Mutex<HashMap<i64, broadcast::Sender<StreamItem>>>,
    sequences: Mutex<HashMap<i64, Arc<tokio::sync::Mutex<Option<i64>>>>>,
    changes: broadcast::Sender<Changed>,
    /// What Claude Code offers under each Profile, since each has plugins and Skills of its own.
    info: Mutex<HashMap<Option<i64>, ClaudeInfo>>,
    /// The Profiles Loom is asking Claude Code about right now.
    probing: Mutex<HashSet<Option<i64>>>,
    /// Each Profile's Usage limit. Sessions from before Profiles existed count under None.
    usage: Mutex<HashMap<Option<i64>, UsageState>>,
}

#[singleton]
async fn session_hub() -> laravel::Result<SessionHub> {
    Ok(SessionHub {
        live: Mutex::default(),
        streams: Mutex::default(),
        sequences: Mutex::default(),
        changes: broadcast::channel(256).0,
        probing: Mutex::default(),
        usage: Mutex::default(),
        info: Mutex::default(),
    })
}

/// Why a User of a Served Loom without a Profile can't start a Session.
pub const NO_PROFILE: &str = "Add a Profile on the Profiles page and log it in to Claude to start work.";

/// What Loom shows before Claude Code has said what it offers under a Profile.
fn assumed_info() -> ClaudeInfo {
    ClaudeInfo {
        version: None,
        models: [
            ("default", "Default"),
            ("fable", "Fable"),
            ("opus", "Opus"),
            ("sonnet", "Sonnet"),
            ("haiku", "Haiku"),
        ]
        .into_iter()
        .map(|(value, label)| ModelOption {
            value: value.to_owned(),
            label: label.to_owned(),
            reasoning_levels: if value == "haiku" {
                Vec::new()
            } else {
                REASONING_LEVELS.map(str::to_owned).into()
            },
            more: false,
        })
        .collect(),
        commands: Vec::new(),
    }
}

impl SessionHub {
    /// A new Session of the User's work, under their Current Profile. On a Served Loom a User
    /// without one starts nothing: the server's own Claude login isn't theirs to spend.
    pub async fn create(&self, new: NewSession) -> laravel::Result<Session> {
        let profile_id = Profile::current_id(new.user_id).await?;

        if profile_id.is_none() && laravel::config().section::<Loom>().served {
            laravel::abort!(409, "{NO_PROFILE}");
        }

        let session = create!(Session {
            user_id: new.user_id,
            profile_id: profile_id,
            project_id: new.project_id,
            effort_id: new.effort_id,
            ticket_id: new.ticket_id,
            map_id: new.map_id,
            decision_id: new.decision_id,
            kind: new.kind,
            title: new.title,
            cwd: new.cwd,
            claude_session_id: laravel::str::uuid().to_string(),
            mcp_token: laravel::str::random(40),
            state: state::IDLE,
            permission_mode: new.permission_mode,
            model: new.model,
            reasoning_level: new.reasoning_level,
            change_kept: true,
        })
        .await?;

        self.changed("sessions", session.id, session.user_id);

        Ok(session)
    }

    /// Sends the user's message to the Session, starting or resuming Claude Code when it isn't
    /// running. A message sent while a turn is open is taken up when its tool calls finish.
    pub async fn send(&self, session_id: i64, text: &str) -> laravel::Result<()> {
        let session = Session::find_or_fail(session_id).await?;

        if session.state == state::ENDED {
            laravel::abort!(409, "This Session has ended.");
        }

        self.append(session_id, "user", json!({ "text": text })).await?;

        let claude = match self.running(session_id) {
            Some(claude) => claude,
            None => {
                if session.state == state::INTERRUPTED {
                    self.notice(session_id, "Resumed.", "info").await?;
                }

                self.start(&session).await?
            }
        };

        // The state changes first: Claude Code may finish the turn before this function returns.
        self.set_state(session_id, state::WORKING).await?;

        if !claude.send(&protocol::user_message(text)) {
            self.stop_process(session_id);
            self.set_state(session_id, state::INTERRUPTED).await?;
            laravel::abort!(
                503,
                "Claude Code stopped taking messages. Send the message again to restart it."
            );
        }

        Ok(())
    }

    pub async fn answer(&self, waiting_point: WaitingPoint, answer: Answer) -> laravel::Result<()> {
        if waiting_point.status != status::PENDING {
            return Ok(());
        }

        let session_id = waiting_point.session_id;
        let payload = waiting_point.payload.clone();
        let request_id = waiting_point.request_id.clone().unwrap_or_default();

        let (outcome, note, reply) = match answer {
            Answer::Allow => (
                "allowed",
                None,
                Some(protocol::allow(&request_id, &payload["input"], &[])),
            ),
            Answer::AllowAlways => {
                let suggestions = payload["suggestions"].as_array().cloned().unwrap_or_default();
                let note = Some("for the rest of this Session".to_owned());

                (
                    "allowed",
                    note,
                    Some(protocol::allow(&request_id, &payload["input"], &suggestions)),
                )
            }
            Answer::Deny(reason) => {
                let message = match &reason {
                    Some(reason) => format!("The user denied this tool call in Loom. Reason: {reason}"),
                    None => "The user denied this tool call in Loom.".to_owned(),
                };

                ("denied", reason, Some(protocol::deny(&request_id, &message)))
            }
            Answer::Question(answers) => {
                let mut input = payload["input"].clone();
                input["answers"] = json!(answers);
                let note = answers.values().cloned().collect::<Vec<_>>().join("; ");

                ("answered", Some(note), Some(protocol::allow(&request_id, &input, &[])))
            }
            Answer::Round(answers) => {
                self.resolve(waiting_point, "answered", None).await?;

                return self.send(session_id, &round_reply(&payload, &answers)).await;
            }
            Answer::NoneOfThese(feedback) => {
                let note = match feedback.as_str() {
                    "" => "None of these".to_owned(),
                    feedback => format!("None of these: {feedback}"),
                };
                self.resolve(waiting_point, "answered", Some(note)).await?;

                return self.send(session_id, &none_of_these(&feedback)).await;
            }
            Answer::Carry(position) => {
                let title = payload["opportunities"][position - 1]["title"]
                    .as_str()
                    .unwrap_or_default()
                    .to_owned();
                self.resolve(waiting_point, "answered", Some(format!("Carry this one: {title}")))
                    .await?;

                return self.send(session_id, &carry(position, &title)).await;
            }
        };

        // The Waiting point is closed before Claude Code hears the answer, because it may finish
        // the turn at once and the Session's state must not then be set back to Working.
        self.resolve(waiting_point, outcome, note).await?;
        self.settle(session_id).await?;

        if let (Some(reply), Some(claude)) = (reply, self.running(session_id)) {
            claude.send(&reply);
        }

        Ok(())
    }

    /// Cuts the current turn short. The Session stays open for the next message.
    pub async fn interrupt(&self, session_id: i64) -> laravel::Result<()> {
        match self.running(session_id) {
            Some(claude) => {
                claude.send(&protocol::interrupt(&laravel::str::uuid().to_string()));
            }
            None => self.set_state(session_id, state::IDLE).await?,
        }

        self.cancel_waiting_points(session_id, false).await
    }

    pub async fn set_mode(&self, session_id: i64, mode: &str) -> laravel::Result<()> {
        if let Some(claude) = self.running(session_id) {
            claude.send(&protocol::set_permission_mode(&laravel::str::uuid().to_string(), mode));
        }

        update!(Session::query().filter(Session::id.eq(session_id)) { permission_mode: mode }).await?;
        self.publish_state(session_id).await
    }

    /// Switches the Session's model and Reasoning level from its next turn on.
    pub async fn set_model(&self, session_id: i64, model: &str, reasoning_level: Option<&str>) -> laravel::Result<()> {
        let session = Session::find_or_fail(session_id).await?;

        if session.state == state::ENDED {
            laravel::abort!(409, "This Session has ended.");
        }

        let mid_turn = session.state == state::WORKING
            || self
                .pending_waiting_points(session_id)
                .await?
                .iter()
                .any(|waiting_point| waiting_point.request_id.is_some());

        if mid_turn {
            laravel::abort!(409, "Switch the model once this turn has finished.");
        }

        update!(Session::query().filter(Session::id.eq(session_id)) {
            model: model,
            reasoning_level: reasoning_level
        })
        .await?;

        if let Some(claude) = self.running(session_id) {
            let model = (model != "default").then_some(model);
            claude.send(&protocol::set_model(&laravel::str::uuid().to_string(), model));

            if let Some(level) = reasoning_level {
                claude.send(&protocol::set_reasoning_level(&laravel::str::uuid().to_string(), level));
            }
        }

        let label = self
            .info(session.profile_id)
            .models
            .iter()
            .find(|option| option.value == model)
            .map_or_else(|| model.to_owned(), |option| option.label.clone());
        let switched = match reasoning_level {
            Some(level) => format!("Switched to {label} · {level}."),
            None => format!("Switched to {label}."),
        };

        self.notice(session_id, &switched, "info").await?;
        self.publish_state(session_id).await
    }

    /// Closes the Session for good and ends its Claude Code process.
    pub async fn end(&self, session_id: i64) -> laravel::Result<()> {
        self.stop_process(session_id);
        self.cancel_waiting_points(session_id, true).await?;
        self.set_state(session_id, state::ENDED).await
    }

    /// Forgets the Session for good, its Transcript with it, after ending it if it isn't Ended
    /// yet. The scratch folder Loom made for it in its home goes too.
    pub async fn delete(&self, session_id: i64) -> laravel::Result<()> {
        let Some(session) = Session::find(session_id).await? else {
            return Ok(());
        };

        if session.state != state::ENDED {
            self.end(session_id).await?;
        }

        TranscriptEvent::query()
            .filter(TranscriptEvent::session_id.eq(session_id))
            .delete()
            .await?;
        WaitingPoint::query()
            .filter(WaitingPoint::session_id.eq(session_id))
            .delete()
            .await?;
        ChangedFile::query()
            .filter(ChangedFile::session_id.eq(session_id))
            .delete()
            .await?;
        Session::query().filter(Session::id.eq(session_id)).delete().await?;

        self.streams.lock().expect("streams").remove(&session_id);
        self.sequences.lock().expect("sequences").remove(&session_id);

        if let Some(folder) = scratch_folder(&session.cwd) {
            remove_folder(&folder).await;
        }

        self.changed("sessions", session_id, session.user_id);

        Ok(())
    }

    /// Lets the Session's Claude Code process go without ending the Session.
    pub fn stop_process(&self, session_id: i64) {
        if let Some(claude) = self.live.lock().expect("live sessions").remove(&session_id) {
            claude.kill();
        }
    }

    /// Stops the Claude Code processes of a removed User's Sessions. A Session cut off mid-turn is
    /// Interrupted, as when its process stops unexpectedly; the others stay Idle.
    pub async fn stop_processes_of(&self, user_id: i64) -> laravel::Result<()> {
        let running: Vec<i64> = self.live.lock().expect("live sessions").keys().copied().collect();
        let sessions = Session::query()
            .filter(Session::user_id.eq(user_id) & Session::id.is_in(running))
            .get()
            .await?;

        for session in sessions {
            self.stop_process(session.id);

            if session.state == state::WORKING || session.state == state::NEEDS_YOU {
                self.cancel_waiting_points(session.id, false).await?;
                self.notice(
                    session.id,
                    "Claude Code stopped because its User was removed.",
                    "warning",
                )
                .await?;
                self.set_state(session.id, state::INTERRUPTED).await?;
                crate::factory::turn_ended(&session).await?;
            }
        }

        Ok(())
    }

    /// Lets go of the Claude Code processes of Sessions that have sat Idle for half an hour. Such a
    /// Session stays Idle, and Claude Code picks the conversation up again with its next message.
    pub async fn reap_idle(&self) -> laravel::Result<()> {
        let running: Vec<i64> = self.live.lock().expect("live sessions").keys().copied().collect();

        for session_id in running {
            let quiet = match Session::find(session_id).await? {
                Some(session) => session.state == state::IDLE && session.updated_at.plus(30.minutes()).is_past(),
                None => true,
            };

            if quiet {
                self.stop_process(session_id);
            }
        }

        Ok(())
    }

    pub async fn notice(&self, session_id: i64, text: &str, level: &str) -> laravel::Result<()> {
        self.append(session_id, "notice", json!({ "text": text, "level": level }))
            .await?;

        Ok(())
    }

    /// Records a Transcript event and shows it to the pages watching the Session.
    pub async fn append(&self, session_id: i64, kind: &str, data: Value) -> laravel::Result<StreamItem> {
        let sequence = Arc::clone(self.sequences.lock().expect("sequences").entry(session_id).or_default());
        let mut last = sequence.lock().await;

        let seq = match *last {
            Some(last) => last + 1,
            None => Session::find_or_fail(session_id).await?.last_seq + 1,
        };

        let event = create!(TranscriptEvent {
            session_id,
            seq,
            kind,
            data: (data.clone()),
            created_at: laravel::now()
        })
        .await?;
        update!(Session::query().filter(Session::id.eq(session_id)) { last_seq: seq }).await?;
        *last = Some(seq);

        let item = StreamItem::from(event);
        self.publish(session_id, item.clone());

        Ok(item)
    }

    /// Shows the pages watching the Session something that isn't kept.
    pub fn publish_passing(&self, session_id: i64, kind: &str, data: Value) {
        self.publish(
            session_id,
            StreamItem {
                seq: None,
                kind: kind.to_owned(),
                data,
                at: now(),
            },
        );
    }

    pub fn subscribe(&self, session_id: i64) -> broadcast::Receiver<StreamItem> {
        self.streams
            .lock()
            .expect("streams")
            .entry(session_id)
            .or_insert_with(|| broadcast::channel(1024).0)
            .subscribe()
    }

    pub fn subscribe_to_changes(&self) -> broadcast::Receiver<Changed> {
        self.changes.subscribe()
    }

    /// Resolves once the User is removed, so their open streams end with their sign-in. Their
    /// pages hear of it first, and reload into signing in.
    pub fn removal_of(&self, user_id: i64) -> impl Future<Output = ()> + Send + 'static {
        let mut changes = self.subscribe_to_changes();

        async move {
            loop {
                if User::find(user_id)
                    .await
                    .is_ok_and(|user| user.is_none_or(|user| user.removed_at.is_some()))
                {
                    return;
                }

                // Only a change to the User, or one missed, can be their removal.
                loop {
                    match changes.recv().await {
                        Ok(change) if change.topic == "users" && change.id == user_id => break,
                        Ok(_) => {}
                        Err(broadcast::error::RecvError::Lagged(_)) => break,
                        Err(broadcast::error::RecvError::Closed) => return,
                    }
                }
            }
        }
    }

    pub fn changed(&self, topic: &'static str, id: i64, user_id: impl Into<Option<i64>>) {
        let _ = self.changes.send(Changed {
            topic,
            id,
            user_id: user_id.into(),
        });
    }

    /// What Loom knows about Claude Code under a Profile: its version, models and Skills. Until a
    /// Session under it has told Loom, Loom asks Claude Code itself in the background, and pages
    /// hear when the answer is in.
    pub fn info(&self, profile_id: Option<i64>) -> ClaudeInfo {
        let known = self.info.lock().expect("claude info").get(&profile_id).cloned();

        if let Some(info) = known {
            return info;
        }

        if self.probing.lock().expect("probing").insert(profile_id) {
            laravel::task::spawn(pump::probe(profile_id));
        }

        assumed_info()
    }

    /// A Profile's Usage limit, window by window. A window whose reset has passed shows as
    /// unused, since nothing has been spent in it yet.
    pub fn usage(&self, profile_id: Option<i64>) -> Usage {
        let profiles = self.usage.lock().expect("usage");
        let Some(usage) = profiles.get(&profile_id) else {
            return Usage::default();
        };
        let now = laravel::now().timestamp().as_second();

        let mut windows: Vec<ShownWindow> = usage
            .windows
            .iter()
            .map(|window| {
                let over = window.resets_at.is_some_and(|resets_at| resets_at <= now);

                ShownWindow {
                    kind: window.kind.clone(),
                    used: if over { 0.0 } else { window.used },
                    resets_at: window
                        .resets_at
                        .and_then(|at| laravel::time::Timestamp::from_second(at).ok()),
                    reached: window.reached && !over,
                }
            })
            .collect();

        windows.sort_by_key(|window| match window.kind.as_str() {
            "five_hour" => 0,
            "seven_day" => 1,
            _ => 2,
        });

        Usage {
            windows,
            // Credits only carry Claude Code past a limit, so they end when that window resets.
            on_credits: usage.on_credits && usage.credits_until.is_none_or(|until| until > now),
        }
    }

    /// The window a Profile's Usage estimates count in.
    pub fn estimated_window(&self, profile_id: Option<i64>) -> &'static str {
        self.usage
            .lock()
            .expect("usage")
            .get(&profile_id)
            .map_or("five_hour", UsageState::estimated_window)
    }

    /// When Claude Code may work again under a Profile, if a window of its Usage limit is used up
    /// and no Usage credits carry it on.
    pub fn usage_resets_at(&self, profile_id: Option<i64>) -> Option<laravel::time::Timestamp> {
        let usage = self.usage(profile_id);

        if usage.on_credits {
            return None;
        }

        // A model's own weekly limit stops only that model, so it holds nothing back.
        usage
            .windows
            .iter()
            .filter(|window| window.reached && (window.kind == "five_hour" || window.kind == "seven_day"))
            .filter_map(|window| window.resets_at)
            .max()
    }

    /// Asks Claude Code for a Profile's Usage limit once, so pages have it before any Session has
    /// run under it. With no Profile given, asks under whatever config dir Loom was started with.
    pub fn ask_for_usage(&self, profile: Option<&Profile>) {
        let profile_id = profile.map(|profile| profile.id);
        let ask = {
            let mut profiles = self.usage.lock().expect("usage");
            let usage = profiles.entry(profile_id).or_default();
            // A Session may already have told Loom, and a later answer would only be older.
            !std::mem::replace(&mut usage.asked, true) && usage.windows.is_empty()
        };

        if ask {
            let config_dir = profile.map(|profile| profile.config_dir.clone().into());
            laravel::task::spawn(pump::ask_for_usage(profile_id, config_dir));
        }
    }

    /// Takes in the windows Claude Code reported under a Profile. Says whether this report moved
    /// the Profile onto Usage credits.
    pub(crate) fn record_usage(
        &self,
        profile_id: Option<i64>,
        owner: Option<i64>,
        windows: Vec<protocol::UsageWindow>,
        on_credits: Option<bool>,
    ) -> bool {
        let mut profiles = self.usage.lock().expect("usage");
        let usage = profiles.entry(profile_id).or_default();

        for window in windows {
            let estimated = window.kind == usage.estimated_window();

            match usage.windows.iter().position(|known| known.kind == window.kind) {
                Some(index) => {
                    let known = &usage.windows[index];

                    if estimated && known.resets_at == window.resets_at {
                        usage.risen += (window.used - known.used).max(0.0);
                    } else if estimated {
                        // A fresh window: what was spent before belongs to the old one.
                        usage.risen = 0.0;
                        usage.spent = 0.0;
                    }

                    usage.windows[index] = window;
                }
                None => usage.windows.push(window),
            }
        }

        let was_on_credits = usage.on_credits;

        if let Some(on_credits) = on_credits {
            usage.on_credits = on_credits;
            usage.credits_until = usage
                .windows
                .iter()
                .filter(|window| window.reached)
                .filter_map(|window| window.resets_at)
                .max();
        }

        drop(profiles);
        self.changed("usage", 0, owner);

        on_credits == Some(true) && !was_on_credits
    }

    /// Takes in a Session's running total of what it spent. Once the window has moved and work
    /// has been paid for since the last sample, the two make a new one.
    pub(crate) fn spend(&self, session_id: i64, profile_id: Option<i64>, total: f64) -> Option<Sample> {
        let mut profiles = self.usage.lock().expect("usage");
        let usage = profiles.entry(profile_id).or_default();
        let before = usage.totals.insert(session_id, total).unwrap_or(0.0);

        // A total below the last one comes from a new Claude Code process, which counts afresh.
        usage.spent += if total >= before { total - before } else { total };

        if usage.risen <= 0.0 || usage.spent <= 0.0 {
            return None;
        }

        let sample = Sample {
            profile_id,
            window: usage.estimated_window().to_owned(),
            percent: usage.risen,
            cost_usd: usage.spent,
        };
        usage.risen = 0.0;
        usage.spent = 0.0;

        Some(sample)
    }

    pub fn is_running(&self, session_id: i64) -> bool {
        self.running(session_id).is_some()
    }

    /// After a restart no Claude Code process is left, so every Session that was mid-turn is
    /// Interrupted, and the permission requests those processes were waiting on are gone.
    pub async fn interrupt_all_after_restart(&self) -> laravel::Result<()> {
        let cut_off = Session::query()
            .filter(Session::state.is_in([state::WORKING, state::NEEDS_YOU]))
            .get()
            .await?;

        for session in cut_off {
            if self.is_running(session.id) {
                continue;
            }

            self.cancel_waiting_points(session.id, false).await?;
            self.notice(session.id, "Loom restarted while this Session was working.", "warning")
                .await?;
            self.set_state(session.id, state::INTERRUPTED).await?;
        }

        Ok(())
    }

    /// The Reasoning level a Session of `model` under a Profile starts at when nobody chose one:
    /// high, or the nearest level below that the model supports. None for a model without levels.
    pub fn default_reasoning_level(&self, profile_id: Option<i64>, model: Option<&str>) -> Option<String> {
        let info = self.info(profile_id);
        let option = info
            .models
            .iter()
            .find(|option| option.value == model.unwrap_or("default"))?;
        let rank = |level: &str| REASONING_LEVELS.iter().position(|known| *known == level);
        let high = rank("high");

        option
            .reasoning_levels
            .iter()
            .rfind(|level| rank(level) <= high)
            .or(option.reasoning_levels.first())
            .cloned()
    }

    pub(crate) async fn set_state(&self, session_id: i64, new_state: &str) -> laravel::Result<()> {
        update!(Session::query().filter(Session::id.eq(session_id)) { state: new_state }).await?;
        self.publish_state(session_id).await
    }

    /// Moves the Session to the state its Waiting points and its turn call for.
    pub(crate) async fn settle(&self, session_id: i64) -> laravel::Result<()> {
        let session = Session::find_or_fail(session_id).await?;

        if session.state == state::ENDED || session.state == state::INTERRUPTED {
            return Ok(());
        }

        let pending = self.pending_waiting_points(session_id).await?;
        let blocking_the_turn = pending.iter().any(|waiting_point| waiting_point.request_id.is_some());

        let settled = if blocking_the_turn || (session.state == state::IDLE && !pending.is_empty()) {
            state::NEEDS_YOU
        } else if session.state == state::NEEDS_YOU && pending.is_empty() {
            if self.is_running(session_id) {
                state::WORKING
            } else {
                state::IDLE
            }
        } else {
            return Ok(());
        };

        self.set_state(session_id, settled).await
    }

    pub(crate) async fn pending_waiting_points(&self, session_id: i64) -> laravel::Result<Vec<WaitingPoint>> {
        WaitingPoint::query()
            .filter(WaitingPoint::session_id.eq(session_id) & WaitingPoint::status.eq(status::PENDING))
            .get()
            .await
    }

    pub(crate) async fn resolve(
        &self,
        mut waiting_point: WaitingPoint,
        outcome: &str,
        note: Option<String>,
    ) -> laravel::Result<()> {
        let resolved = if outcome == "cancelled" {
            status::CANCELLED
        } else {
            status::RESOLVED
        };

        update!(waiting_point { status: resolved }).await?;
        self.append(
            waiting_point.session_id,
            "waiting_point_resolved",
            json!({ "id": waiting_point.id, "outcome": outcome, "note": note }),
        )
        .await?;

        Ok(())
    }

    /// Withdraws the Session's open Waiting points. A Question round or a scan outlives its process,
    /// so it is only withdrawn when `rounds_too` says the Session itself is over.
    pub(crate) async fn cancel_waiting_points(&self, session_id: i64, rounds_too: bool) -> laravel::Result<()> {
        for waiting_point in self.pending_waiting_points(session_id).await? {
            if rounds_too || !waiting_point::kind::outlives_its_turn(&waiting_point.kind) {
                self.resolve(waiting_point, "cancelled", None).await?;
            }
        }

        Ok(())
    }

    pub(crate) fn remember(&self, profile_id: Option<i64>, owner: Option<i64>, info: ClaudeInfo) {
        self.info.lock().expect("claude info").insert(profile_id, info);
        self.probing.lock().expect("probing").remove(&profile_id);
        self.changed("claude", 0, owner);
    }

    /// The probe found nothing, so the next page that asks may try again.
    pub(crate) fn probe_failed(&self, profile_id: Option<i64>) {
        self.probing.lock().expect("probing").remove(&profile_id);
    }

    /// Forgets a process that exited, answering whether it was still the Session's own: one Loom
    /// let go of, or that a newer process replaced, is no longer.
    pub(crate) fn forget_process(&self, session_id: i64, claude: &Arc<Claude>) -> bool {
        let mut live = self.live.lock().expect("live sessions");
        let current = live
            .get(&session_id)
            .is_some_and(|current| Arc::ptr_eq(current, claude));

        if current {
            live.remove(&session_id);
        }

        current
    }

    fn running(&self, session_id: i64) -> Option<Arc<Claude>> {
        self.live.lock().expect("live sessions").get(&session_id).cloned()
    }

    async fn start(&self, session: &Session) -> laravel::Result<Arc<Claude>> {
        let launch = launch(session).await?;
        let (claude, output) = Claude::start(&launch).map_err(|error| {
            laravel::Error::msg(format!(
                "Loom couldn't start Claude Code (`{}`): {error}",
                launch.program
            ))
        })?;
        let claude = Arc::new(claude);

        claude.send(&protocol::initialize(pump::INITIALIZE));
        self.live
            .lock()
            .expect("live sessions")
            .insert(session.id, Arc::clone(&claude));
        laravel::task::spawn(pump::run(session.id, Arc::clone(&claude), output));

        Ok(claude)
    }

    async fn publish_state(&self, session_id: i64) -> laravel::Result<()> {
        let session = Session::find_or_fail(session_id).await?;

        self.publish_passing(
            session_id,
            "state",
            json!({ "state": session.state, "permission_mode": session.permission_mode }),
        );
        self.changed("sessions", session_id, session.user_id);

        if let Some(effort_id) = session.effort_id {
            self.changed("efforts", effort_id, session.user_id);
        }

        if let Some(map_id) = session.map_id {
            self.changed("maps", map_id, session.user_id);
        }

        Ok(())
    }

    fn publish(&self, session_id: i64, item: StreamItem) {
        if let Some(stream) = self.streams.lock().expect("streams").get(&session_id) {
            let _ = stream.send(item);
        }
    }
}

impl From<TranscriptEvent> for StreamItem {
    fn from(event: TranscriptEvent) -> Self {
        Self {
            seq: Some(event.seq),
            kind: event.kind,
            data: event.data,
            at: serde_json::to_value(event.created_at).unwrap_or_default(),
        }
    }
}

/// The User whose Profile this is. No Profile means the machine's own Claude Code login, which is
/// no one User's.
pub(crate) async fn owner_of(profile_id: Option<i64>) -> Option<i64> {
    Profile::find(profile_id?)
        .await
        .ok()
        .flatten()
        .map(|profile| profile.user_id)
}

fn now() -> Value {
    serde_json::to_value(laravel::now()).unwrap_or_default()
}

/// How to start Claude Code under a Profile just to ask it something, with no conversation.
pub(crate) async fn probe_launch(config_dir: Option<std::path::PathBuf>) -> laravel::Result<Launch> {
    let config = laravel::config();
    let loom = config.section::<Loom>();
    let cwd = loom.home_path();
    let plugin_dir = std::path::absolute(config.app.base_path.join("plugin"))?;

    tokio::fs::create_dir_all(&cwd).await?;

    Ok(Launch {
        program: loom.claude_bin.clone(),
        script: loom.claude_script.clone(),
        config_dir,
        cwd,
        session_id: laravel::str::uuid().to_string(),
        permission_mode: "default".to_owned(),
        plugin_dir: plugin_dir.is_dir().then_some(plugin_dir),
        ..Launch::default()
    })
}

async fn launch(session: &Session) -> laravel::Result<Launch> {
    let config = laravel::config();
    let loom = config.section::<Loom>();

    tokio::fs::create_dir_all(&session.cwd).await?;

    // Claude Code runs in the Session's folder, so the paths Loom hands it must not be relative.
    let mcp_directory = std::path::absolute(config.app.storage_path("app/mcp"))?;
    tokio::fs::create_dir_all(&mcp_directory).await?;
    let mcp_config = mcp_directory.join(format!("{}.json", session.id));
    let endpoint = format!(
        "{}/api/mcp/{}",
        crate::running::loopback_url(config.section::<Server>().port),
        session.mcp_token
    );
    tokio::fs::write(
        &mcp_config,
        json!({ "mcpServers": { "loom": { "type": "http", "url": endpoint } } }).to_string(),
    )
    .await?;

    let plugin_dir = std::path::absolute(config.app.base_path.join("plugin"))?;

    let config_dir = match session.profile_id {
        Some(profile_id) => Profile::find(profile_id)
            .await?
            .map(|profile| profile.config_dir.into()),
        None => None,
    };

    // In an Effort the remote and the tracker are Loom's alone, and so is what a Folder Project's
    // Snapshot doesn't cover.
    let mut disallowed_tools = Vec::new();

    if session.kind != kind::CHAT {
        disallowed_tools.extend(
            [
                "Bash(git push *)",
                "Bash(gh *)",
                "PowerShell(git push *)",
                "PowerShell(gh *)",
            ]
            .map(str::to_owned),
        );

        if let Some(project_id) = session.project_id
            && let Some(project) = Project::find(project_id).await?
            && project.is_folder()
        {
            disallowed_tools.extend(links::deny_rules(&session.cwd, &project.path).await);
        }
    }

    Ok(Launch {
        program: loom.claude_bin.clone(),
        script: loom.claude_script.clone(),
        config_dir,
        cwd: session.cwd.clone().into(),
        session_id: session.claude_session_id.clone(),
        resume: session.claude_started,
        model: session.model.clone().filter(|model| model != "default"),
        reasoning_level: session.reasoning_level.clone(),
        permission_mode: session.permission_mode.clone(),
        mcp_config: Some(mcp_config),
        plugin_dir: plugin_dir.is_dir().then_some(plugin_dir),
        allowed_tools: handoffs::tools_for(session)
            .await?
            .iter()
            .map(|tool| format!("mcp__loom__{tool}"))
            .collect(),
        disallowed_tools,
        one_off: false,
    })
}

/// What Claude Code reads as the user's answers to a Question round.
fn round_reply(payload: &Value, answers: &[RoundAnswer]) -> String {
    let questions = payload["questions"].as_array().cloned().unwrap_or_default();
    let mut reply = String::from("My answers to your questions:\n");

    for (index, question) in questions.iter().enumerate() {
        let title = question["title"].as_str().unwrap_or("Question");
        let number = index + 1;

        let line = match answers.get(index) {
            Some(RoundAnswer { accepted: true, answer }) if answer.trim().is_empty() => {
                format!(
                    "yes, your recommendation ({})",
                    question["recommendation"].as_str().unwrap_or_default()
                )
            }
            Some(RoundAnswer { accepted: true, answer }) => format!(
                "yes, your recommendation ({}), with this note: {}",
                question["recommendation"].as_str().unwrap_or_default(),
                answer.trim()
            ),
            Some(RoundAnswer { answer, .. }) if !answer.trim().is_empty() => answer.trim().to_owned(),
            _ => "(no answer)".to_owned(),
        };

        reply.push_str(&format!("\nQ{number} - {title}: {line}"));
    }

    reply
}

/// What Claude Code reads when the user picks none of its Deepening opportunities.
fn none_of_these(feedback: &str) -> String {
    let steer = match feedback {
        "" => String::new(),
        feedback => format!(" {feedback}"),
    };

    format!(
        "None of these Deepening opportunities.{steer}

Scan again with this in mind, and submit the new report with submit_scan."
    )
}

/// What Claude Code reads when the user carries one of its Deepening opportunities.
fn carry(position: usize, title: &str) -> String {
    format!(
        "Carry this one: Deepening opportunity {position}, \"{title}\". Loom has retitled the Effort after it.

Grill the user on this opportunity until the design is agreed, then recommend the Route."
    )
}

/// The folder of its own Loom made in its home for a Session that works in no Project: a Chat's or
/// a Retro's. None for a Session that works in a Project or a Worktree.
fn scratch_folder(cwd: &str) -> Option<std::path::PathBuf> {
    let home = laravel::config().section::<Loom>().home_path();
    let cwd = std::path::Path::new(cwd);

    [home.join("chats"), home.join("retros")]
        .iter()
        .any(|scratch| cwd.parent() == Some(scratch.as_path()))
        .then(|| cwd.to_path_buf())
}

/// Removes the folder, waiting a moment for a process that was just let go to stop holding it.
async fn remove_folder(folder: &std::path::Path) {
    let mut tries = 0;

    loop {
        match tokio::fs::remove_dir_all(folder).await {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => {
                tries += 1;

                if tries == 20 {
                    laravel::report(laravel::Error::from(error));
                    return;
                }

                tokio::time::sleep(std::time::Duration::from_millis(100)).await;
            }
            _ => return,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_round_reply_names_each_question_with_its_answer() {
        let payload = json!({ "questions": [
            { "title": "Storage", "recommendation": "SQLite" },
            { "title": "Auth", "recommendation": "None" },
            { "title": "Port", "recommendation": "7420" },
        ] });
        let answers = [
            RoundAnswer {
                accepted: true,
                answer: String::new(),
            },
            RoundAnswer {
                accepted: false,
                answer: "Passkeys".into(),
            },
            RoundAnswer {
                accepted: true,
                answer: "but make it configurable".into(),
            },
        ];

        let reply = round_reply(&payload, &answers);

        assert!(reply.contains("Q1 - Storage: yes, your recommendation (SQLite)"));
        assert!(reply.contains("Q2 - Auth: Passkeys"));
        assert!(reply.contains("Q3 - Port: yes, your recommendation (7420), with this note: but make it configurable"));
    }
}
