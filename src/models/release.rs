use laravel::auth::{Access, policy};
use laravel::model::model;
use laravel::time::Timestamp;

use super::User;

/// A numbered version of a Project, cut by the user, bundling the Efforts merged since the last.
#[model]
pub struct Release {
    pub id: i64,
    pub user_id: i64,
    pub project_id: i64,
    pub state: String,
    pub version: String,
    /// The Bump that took the previous Version to this one, `none` when the user set it by hand.
    pub bump: String,
    pub notes: String,
    pub tag: Option<String>,
    /// Once the tag is pushed the Release is public, so it can be retried but no longer ended.
    #[default]
    pub tagged: bool,
    pub url: Option<String>,
    pub busy: Option<String>,
    pub error: Option<String>,
    /// Why the Project's checkout wasn't Fast-forwarded after this landed on the remote's Base branch.
    pub fast_forward_failed: Option<String>,
    pub published_at: Option<Timestamp>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

pub struct ReleasePolicy;

#[policy]
impl ReleasePolicy {
    /// Every User sees a Release, but only the User who cut it approves, revises, retries or ends
    /// it, so nobody takes over a half-done Release.
    pub fn drive(user: &User, release: &Release) -> Access {
        if user.id == release.user_id {
            Access::allow()
        } else {
            Access::deny("Only the User who cut this Release can act on it.")
        }
    }
}

impl Release {
    /// A Release still under way holds the Project's merges back, so its contents don't change.
    pub fn is_open(&self) -> bool {
        state::OPEN.contains(&self.state.as_str())
    }
}

pub mod state {
    pub const DRAFT: &str = "draft";
    pub const GATING: &str = "gating";
    pub const PUBLISHING: &str = "publishing";
    pub const PUBLISHED: &str = "published";
    pub const FAILED: &str = "failed";
    pub const ENDED: &str = "ended";

    pub const OPEN: [&str; 4] = [DRAFT, GATING, PUBLISHING, FAILED];
}
