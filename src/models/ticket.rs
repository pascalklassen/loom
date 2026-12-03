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
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl Ticket {
    /// The positions of the Tickets blocking this one.
    pub fn blockers(&self) -> Vec<i64> {
        serde_json::from_value(self.blocked_by.clone()).unwrap_or_default()
    }

    pub fn criteria(&self) -> Vec<String> {
        serde_json::from_value(self.acceptance_criteria.clone()).unwrap_or_default()
    }
}

pub mod state {
    pub const PENDING: &str = "pending";
    pub const RUNNING: &str = "running";
    pub const CHECKING: &str = "checking";
    pub const DONE: &str = "done";
    pub const STUCK: &str = "stuck";
}
