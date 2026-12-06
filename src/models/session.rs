use laravel::auth::{Access, policy};
use laravel::db::Condition;
use laravel::model::model;
use laravel::time::Timestamp;
use serde_json::{Value, json};

use super::user::only_their_own;
use super::{ChangedFile, Decision, Effort, Map, Profile, Ticket, Triage, User};

/// One resumable Claude Code conversation. A Chat is a Session with no Effort, a Triage Session
/// triages one Issue, and a Retro Session looks back on a Chat or an Effort.
#[model(table = "loom_sessions")]
pub struct Session {
    pub id: i64,
    /// The User whose work this is: a Chat's, or the User of the Effort, Map, Triage or Retro.
    pub user_id: i64,
    pub project_id: Option<i64>,
    pub effort_id: Option<i64>,
    pub ticket_id: Option<i64>,
    pub map_id: Option<i64>,
    /// The Decision the Session resolves, for a Map's Decision Session.
    pub decision_id: Option<i64>,
    /// The Profile the Session started under, which it keeps for good.
    pub profile_id: Option<i64>,
    pub kind: String,
    pub title: String,
    pub cwd: String,
    pub claude_session_id: String,
    #[default]
    pub claude_started: bool,
    #[serde(skip)]
    pub mcp_token: String,
    pub state: String,
    pub permission_mode: String,
    pub model: Option<String>,
    pub reasoning_level: Option<String>,
    #[default]
    pub last_seq: i64,
    /// Whether Loom kept the Session's Change. Sessions from before it did never had it kept.
    #[default]
    pub change_kept: bool,
    /// Why the Chat's last Commit isn't published yet, until it is.
    pub unpublished: Option<String>,
    /// Whether that is because the remote moved ahead, so a Pull would help.
    #[default]
    pub unpublished_behind: bool,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

pub struct SessionPolicy;

#[policy]
impl SessionPolicy {
    /// Only the User whose work a Session is sees it or drives it. Anyone else is told it doesn't
    /// exist.
    pub fn drive(user: &User, session: &Session) -> Access {
        only_their_own(user, session.user_id)
    }
}

impl Session {
    /// The User's own Chats in the Project.
    pub fn chats_of_user_in(user: &User, project_id: i64) -> Condition {
        Session::user_id.eq(user.id) & Session::project_id.eq(project_id) & Session::kind.eq(kind::CHAT)
    }

    /// The files of the Session's Change as its side panel lists them, and whether Loom kept it.
    pub async fn changed_files(&self) -> laravel::Result<Value> {
        Ok(json!({ "kept": self.change_kept, "files": ChangedFile::listed(self.id).await? }))
    }

    /// What the Session's side panel tells about it beyond the Session itself: the Profile it runs
    /// under, and the branch of the Worktree an Effort's, a Map's or a Triage's Session works in.
    pub async fn details(&self, effort: Option<&Effort>) -> laravel::Result<Value> {
        let profile = match self.profile_id {
            Some(profile_id) => Profile::find(profile_id).await?.map(|profile| profile.name),
            None => None,
        };
        let ticket_branch = match self.ticket_id {
            Some(ticket_id) => Ticket::find(ticket_id).await?.and_then(|ticket| ticket.branch),
            None => None,
        };
        let decision_branch = match self.decision_id {
            Some(decision_id) => Decision::find(decision_id).await?.and_then(|decision| decision.branch),
            None => None,
        };
        let map_branch = match self.map_id {
            Some(map_id) => Map::find(map_id).await?.map(|map| map.branch),
            None => None,
        };
        let triage_branch = match self.kind.as_str() {
            kind::TRIAGE => Triage::first_where(Triage::session_id.eq(self.id))
                .await?
                .map(|triage| triage.branch),
            _ => None,
        };
        let branch = ticket_branch
            .or_else(|| effort.map(|effort| effort.branch.clone()))
            .or(decision_branch)
            .or(map_branch)
            .or(triage_branch);

        Ok(json!({ "profile": profile, "branch": branch }))
    }
}

pub mod kind {
    pub const CHAT: &str = "chat";
    pub const GRILL: &str = "grill";
    pub const DIAGNOSE: &str = "diagnose";
    pub const TICKETS: &str = "tickets";
    pub const IMPLEMENT: &str = "implement";
    pub const REVIEW: &str = "review";
    pub const FIX: &str = "fix";
    pub const PR: &str = "pr";
    pub const CHART: &str = "chart";
    pub const DECISION: &str = "decision";
    pub const HAND_OFF: &str = "hand_off";
    pub const TRIAGE: &str = "triage";
    pub const RETRO: &str = "retro";
}

pub mod state {
    pub const WORKING: &str = "working";
    pub const NEEDS_YOU: &str = "needs_you";
    pub const IDLE: &str = "idle";
    pub const INTERRUPTED: &str = "interrupted";
    pub const ENDED: &str = "ended";

    pub fn label(state: &str) -> &'static str {
        match state {
            WORKING => "Working",
            NEEDS_YOU => "Needs you",
            IDLE => "Idle",
            INTERRUPTED => "Interrupted",
            ENDED => "Ended",
            _ => "Unknown",
        }
    }
}

/// The Reasoning levels Claude Code knows, from least to most.
pub const REASONING_LEVELS: [&str; 5] = ["low", "medium", "high", "xhigh", "max"];

pub const PERMISSION_MODES: [&str; 4] = ["default", "acceptEdits", "plan", "auto"];
