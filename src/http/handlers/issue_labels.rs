use laravel::auth::Authenticated;
use laravel::prelude::*;
use serde::Deserialize;

use super::back;
use crate::factory::triage;
use crate::models::{Project, User};

#[derive(Deserialize)]
pub struct IssueParams {
    issue: i64,
}

#[laravel::input]
#[validate(anyone)]
pub struct Labels {
    #[validate(one_of("bug", "enhancement"))]
    category: Option<String>,
    #[validate(
        required,
        one_of("needs-triage", "needs-info", "ready-for-agent", "ready-for-human", "wontfix")
    )]
    state: String,
    comment: Option<String>,
}

/// The User triages an Issue themselves: sets its category and state, with a comment of their own.
pub async fn update(
    Authenticated(user): Authenticated<User>,
    project: Project,
    Params(params): Params<IssueParams>,
    Valid(input): Valid<Labels>,
) -> laravel::Result<Redirect> {
    back(
        triage::relabel(
            &user,
            &project,
            params.issue,
            input.category.as_deref(),
            &input.state,
            input.comment.as_deref(),
        )
        .await,
    )
}
