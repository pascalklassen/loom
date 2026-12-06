use laravel::auth::{Access, policy};
use laravel::model::model;
use laravel::time::Timestamp;

use super::User;

/// The Triage of one Issue of a Project's Tracker: its Session, which works in a Worktree of its
/// own, cut from the Base branch, until the user approves an outcome that settles the Issue.
#[model]
pub struct Triage {
    pub id: i64,
    pub user_id: i64,
    pub project_id: i64,
    pub issue_number: i64,
    /// The Issue's title when the Triage started.
    pub title: String,
    pub session_id: Option<i64>,
    pub branch: String,
    pub worktree_path: String,
    /// The commit of the Base branch the Worktree was cut from, which its documents land on top of.
    pub forked_from: String,
    pub state: String,
    /// The state label of the last outcome Loom applied to the Issue.
    pub outcome: Option<String>,
    /// The pull request the Triage's documents land by, once it is open.
    pub pr_number: Option<i64>,
    pub pr_url: Option<String>,
    pub busy: Option<String>,
    pub error: Option<String>,
    /// Why the Project's checkout wasn't Fast-forwarded after this landed on the remote's Base branch.
    pub fast_forward_failed: Option<String>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

pub struct TriagePolicy;

#[policy]
impl TriagePolicy {
    /// Only the User triaging an Issue drives its Triage. Anyone else is told it doesn't exist.
    pub fn drive(user: &User, triage: &Triage) -> Access {
        if user.id == triage.user_id {
            Access::allow()
        } else {
            Access::deny_as_not_found()
        }
    }
}

impl Triage {
    pub fn is_over(&self) -> bool {
        self.state != state::RUNNING
    }
}

pub mod state {
    /// Its Session works on the Issue, or waits for the reporter after asking them for more.
    pub const RUNNING: &str = "running";
    /// An outcome that settles the Issue was applied, and the Triage's documents landed.
    pub const DONE: &str = "done";
    /// Given up before an outcome settled the Issue.
    pub const ENDED: &str = "ended";
}
