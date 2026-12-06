use laravel::auth::{Access, policy};
use laravel::db::Condition;
use laravel::model::model;
use laravel::time::Timestamp;

use super::User;
use super::user::only_their_own;

#[model]
pub struct Effort {
    pub id: i64,
    pub user_id: i64,
    pub project_id: i64,
    pub title: String,
    pub idea: String,
    pub slug: String,
    pub branch: String,
    pub worktree_path: String,
    /// The Stages the Effort travels: see `route`.
    #[default]
    pub route: String,
    /// Began with an Architecture scan: its Grill runs at the `scan` Stage's setup. Its Route is
    /// still Full.
    #[default]
    pub architecture: bool,
    /// The Route the Grill Session recommends for leaving Grill, and why in one line.
    pub recommended_route: Option<String>,
    pub route_reason: Option<String>,
    pub stage: String,
    pub busy: Option<String>,
    pub error: Option<String>,
    /// Why the Project's checkout wasn't Fast-forwarded after this landed on the remote's Base branch.
    pub fast_forward_failed: Option<String>,
    pub spec_title: Option<String>,
    pub spec_body: Option<String>,
    pub spec_issue: Option<i64>,
    /// What was agreed and built, as the Session that built an Effort without a Spec put it.
    pub summary: Option<String>,
    /// The Grill Session's closing message when it was asked to build the Effort without a Spec:
    /// the design agreed.
    pub agreement: Option<String>,
    pub review: Option<serde_json::Value>,
    #[default]
    pub review_fixed: bool,
    pub pr_title: Option<String>,
    pub pr_body: Option<String>,
    pub pr_number: Option<i64>,
    pub pr_url: Option<String>,
    pub ended_at: Option<Timestamp>,
    /// The model the user picked for the current Stage's Sessions, over the Project's default.
    pub stage_model: Option<String>,
    pub stage_reasoning_level: Option<String>,
    /// How far the Effort moves the Version, as proposed with its Spec or set by the user.
    pub bump: Option<String>,
    pub bump_reason: Option<String>,
    /// The Release the Effort went out in, once one was cut after it merged.
    pub release_id: Option<i64>,
    /// The Map that handed the Effort off, and the ids of its Decisions the Effort rests on.
    pub map_id: Option<i64>,
    pub decision_ids: Option<serde_json::Value>,
    /// The ids of the Efforts that must merge before this one can start.
    pub blocked_by: Option<serde_json::Value>,
    /// Waiting on its blockers, beside its Stage: it has no branch, Worktree or Session yet, and
    /// `branch` and `worktree_path` are where they will go once it starts.
    #[default]
    pub blocked: bool,
    /// The Issue of the Project's Tracker the Effort was started from, which closes when it merges.
    pub issue_number: Option<i64>,
    /// The patch of its Change, kept once its branch is about to go. Served instead of git's.
    #[serde(skip)]
    pub frozen_patch: Option<String>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

pub struct EffortPolicy;

#[policy]
impl EffortPolicy {
    /// Only the User whose work an Effort is sees it or drives it, and everything under it. Anyone
    /// else is told it doesn't exist.
    pub fn drive(user: &User, effort: &Effort) -> Access {
        only_their_own(user, effort.user_id)
    }
}

impl Effort {
    /// The User's own Efforts in the Project.
    pub fn of_user_in(user: &User, project_id: i64) -> Condition {
        Effort::user_id.eq(user.id) & Effort::project_id.eq(project_id)
    }

    /// An Effort that merged or was ended: nothing moves it on any more.
    pub fn is_over(&self) -> bool {
        self.ended_at.is_some() || self.stage == stage::DONE
    }

    /// The ids of the Decisions of its Map the Effort rests on.
    pub fn rests_on(&self) -> Vec<i64> {
        ids(self.decision_ids.as_ref())
    }

    /// The ids of the Efforts blocking this one.
    pub fn blockers(&self) -> Vec<i64> {
        ids(self.blocked_by.as_ref())
    }

    /// The title of the Merge write-up, the pull request's or the merge commit's, which falls back
    /// to the Effort's own. The write-up is kept in the `pr_` columns whatever the merge route.
    pub fn write_up_title(&self) -> String {
        self.pr_title.clone().unwrap_or_else(|| self.title.clone())
    }

    /// How the Effort is named in Release notes: its Spec's title, or on an Effort without a Spec
    /// the first paragraph of its summary, on one line.
    pub fn release_note(&self) -> String {
        if let Some(title) = &self.spec_title {
            return title.clone();
        }

        self.summary
            .as_deref()
            .and_then(|summary| summary.trim().split("\n\n").next())
            .map(|paragraph| paragraph.split_whitespace().collect::<Vec<_>>().join(" "))
            .filter(|line| !line.is_empty())
            .unwrap_or_else(|| self.title.clone())
    }

    /// The Merge write-up as one commit message, once it is written.
    pub fn write_up_message(&self) -> Option<String> {
        let body = self.pr_body.as_deref()?;

        Some(
            format!("{}\n\n{}", self.write_up_title(), body.trim())
                .trim()
                .to_owned(),
        )
    }
}

fn ids(value: Option<&serde_json::Value>) -> Vec<i64> {
    value
        .and_then(|value| serde_json::from_value(value.clone()).ok())
        .unwrap_or_default()
}

pub mod stage {
    pub const DIAGNOSE: &str = "diagnose";
    pub const GRILL: &str = "grill";
    pub const SPEC: &str = "spec";
    pub const TICKETS: &str = "tickets";
    pub const IMPLEMENT: &str = "implement";
    pub const REVIEW: &str = "review";
    pub const GATES: &str = "gates";
    pub const MERGE: &str = "merge";
    pub const DONE: &str = "done";
}

pub mod route {
    use super::stage::*;

    pub const FULL: &str = "full";
    pub const QUICK: &str = "quick";
    pub const BUG: &str = "bug";

    pub const ALL: [&str; 3] = [FULL, QUICK, BUG];

    /// The Stages an Effort on the Route travels, in order, ending in Done.
    pub fn stages(route: &str) -> &'static [&'static str] {
        match route {
            QUICK => &[GRILL, IMPLEMENT, REVIEW, GATES, MERGE, DONE],
            BUG => &[DIAGNOSE, REVIEW, GATES, MERGE, DONE],
            _ => &[GRILL, SPEC, TICKETS, IMPLEMENT, REVIEW, GATES, MERGE, DONE],
        }
    }

    /// The Stage that comes after `stage` on the Route.
    pub fn after(route: &str, stage: &str) -> Option<&'static str> {
        let stages = stages(route);
        let index = stages.iter().position(|candidate| *candidate == stage)?;

        stages.get(index + 1).copied()
    }
}
