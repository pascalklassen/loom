use laravel::model::model;
use laravel::time::Timestamp;

#[model]
pub struct Ticket {
    pub id: i64,
    pub effort_id: i64,
    pub position: i64,
    pub title: String,
    pub what_to_build: String,
    pub acceptance_criteria: serde_json::Value,
    pub blocked_by: serde_json::Value,
    pub issue_number: Option<i64>,
    pub state: String,
    pub branch: Option<String>,
    pub worktree_path: Option<String>,
    pub session_id: Option<i64>,
    pub summary: Option<String>,
    /// S, M or L, as Claude Code judged the Ticket when it drafted it.
    pub size: Option<String>,
    /// What the Ticket's Session spent, once the Ticket is done.
    pub cost_usd: Option<f64>,
    /// The patch of its Change, kept once its branch is about to go. Served instead of git's.
    #[serde(skip)]
    pub frozen_patch: Option<String>,
    /// The Effort branch's commit the Ticket started from, when it works in the Effort's Worktree
    /// instead of its own. Its Change is measured from here.
    pub started_from: Option<String>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl Ticket {
    /// The positions of the Tickets blocking this one.
    pub fn blockers(&self) -> Vec<i64> {
        serde_json::from_value(self.blocked_by.clone()).unwrap_or_default()
    }

    /// Whether the Ticket works in the Effort's Worktree, on the Effort's branch, with no branch of its own.
    pub fn in_efforts_worktree(&self) -> bool {
        self.started_from.is_some()
    }

    pub fn criteria(&self) -> Vec<String> {
        serde_json::from_value(self.acceptance_criteria.clone()).unwrap_or_default()
    }
}

pub const SIZES: [&str; 3] = ["S", "M", "L"];

pub mod state {
    pub const PENDING: &str = "pending";
    pub const RUNNING: &str = "running";
    pub const CHECKING: &str = "checking";
    pub const DONE: &str = "done";
    pub const STUCK: &str = "stuck";
}
