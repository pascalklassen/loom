use laravel::auth::{Access, policy};
use laravel::model::model;
use laravel::time::Timestamp;

use super::User;

/// Work too big and foggy for one Effort, charted as Decisions in its own branch and Worktree,
/// and handed off as Efforts once the way is clear.
#[model]
pub struct Map {
    pub id: i64,
    pub user_id: i64,
    pub project_id: i64,
    pub title: String,
    pub idea: String,
    pub slug: String,
    pub branch: String,
    pub worktree_path: String,
    pub state: String,
    pub ended_at: Option<Timestamp>,
    /// Where the Map leads, as its Charting Session named it.
    pub destination: Option<String>,
    pub notes: Option<String>,
    /// What is not yet specified, one entry per piece of fog.
    pub fog: serde_json::Value,
    pub out_of_scope: serde_json::Value,
    /// The Map's issue on the Tracker, once it is published.
    pub issue_number: Option<i64>,
    /// The pull request the Map's documents merge by, once it is open.
    pub pr_number: Option<i64>,
    pub pr_url: Option<String>,
    pub busy: Option<String>,
    pub error: Option<String>,
    /// Why the Project's checkout wasn't Fast-forwarded after this landed on the remote's Base branch.
    pub fast_forward_failed: Option<String>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

pub struct MapPolicy;

#[policy]
impl MapPolicy {
    /// Only the User whose work a Map is sees it or drives it, and everything under it. Anyone
    /// else is told it doesn't exist.
    pub fn drive(user: &User, map: &Map) -> Access {
        if user.id == map.user_id {
            Access::allow()
        } else {
            Access::deny_as_not_found()
        }
    }
}

impl Map {
    /// A Map that was ended or is done: nothing moves it on any more.
    pub fn is_over(&self) -> bool {
        self.ended_at.is_some() || self.state == state::DONE
    }
}

/// Where a Map stands. The user moves it with the Map actions: End, `factory::maps::end`, and
/// Reopen of a resolved Decision, `factory::maps::reopen`.
pub mod state {
    pub const CHARTING: &str = "charting";
    pub const WAYFINDING: &str = "wayfinding";
    pub const HANDING_OFF: &str = "handing_off";
    pub const DONE: &str = "done";
}
