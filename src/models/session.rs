use laravel::model::model;
use laravel::time::Timestamp;

/// One resumable Claude Code conversation. A Chat is a Session with no Effort.
#[model(table = "loom_sessions")]
pub struct Session {
    pub id: i64,
    pub project_id: Option<i64>,
    pub effort_id: Option<i64>,
    pub ticket_id: Option<i64>,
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
    #[default]
    pub last_seq: i64,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

pub mod kind {
    pub const CHAT: &str = "chat";
    pub const GRILL: &str = "grill";
    pub const TICKETS: &str = "tickets";
    pub const IMPLEMENT: &str = "implement";
    pub const REVIEW: &str = "review";
    pub const FIX: &str = "fix";
    pub const PR: &str = "pr";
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

pub const PERMISSION_MODES: [&str; 4] = ["default", "acceptEdits", "plan", "auto"];
