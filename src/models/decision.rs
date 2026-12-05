use laravel::model::model;
use laravel::time::Timestamp;

/// One open question on a Map's way to its Destination, resolved by one Session of its own.
#[model]
pub struct Decision {
    pub id: i64,
    pub map_id: i64,
    pub position: i64,
    pub title: String,
    pub question: String,
    pub kind: String,
    /// Whether resolving it needs the user in the loop, rather than Claude Code alone (AFK).
    pub hitl: bool,
    pub blocked_by: serde_json::Value,
    pub state: String,
    pub answer: Option<String>,
    /// The answer in one line, as the Map shows it.
    pub gist: Option<String>,
    /// The local branch a prototype Decision's throwaway code moved to.
    pub prototype_branch: Option<String>,
    pub session_id: Option<i64>,
    pub branch: Option<String>,
    pub worktree_path: Option<String>,
    pub issue_number: Option<i64>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl Decision {
    /// The positions of the Decisions blocking this one.
    pub fn blockers(&self) -> Vec<i64> {
        serde_json::from_value(self.blocked_by.clone()).unwrap_or_default()
    }

    /// Resolved or ruled out of scope: nothing waits on it any more.
    pub fn is_settled(&self) -> bool {
        self.state == state::RESOLVED || self.state == state::OUT_OF_SCOPE
    }

    /// The Decisions among the Map's that still block this one.
    pub fn waits_on<'a>(&self, decisions: &'a [Decision]) -> Vec<&'a Decision> {
        let blockers = self.blockers();

        decisions
            .iter()
            .filter(|decision| blockers.contains(&decision.position) && !decision.is_settled())
            .collect()
    }

    /// Open or running, with nothing left blocking it.
    pub fn is_on_frontier(&self, decisions: &[Decision]) -> bool {
        !self.is_settled() && self.waits_on(decisions).is_empty()
    }
}

pub mod kind {
    pub const RESEARCH: &str = "research";
    pub const PROTOTYPE: &str = "prototype";
    pub const GRILLING: &str = "grilling";
    pub const TASK: &str = "task";

    pub const ALL: [&str; 4] = [RESEARCH, PROTOTYPE, GRILLING, TASK];
}

pub mod state {
    pub const OPEN: &str = "open";
    pub const RUNNING: &str = "running";
    pub const RESOLVED: &str = "resolved";
    pub const OUT_OF_SCOPE: &str = "out_of_scope";
}
