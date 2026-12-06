use laravel::auth::Authenticated;
use laravel::inertia;
use laravel::prelude::*;
use serde_json::{Value, json};

use crate::factory::triage;
use crate::models::{Project, User};

/// The Triage view of the Project's Tracker, read from GitHub: the Issues that need triage and
/// those ready for an Effort. What went wrong reading them, if anything.
pub async fn index(Authenticated(user): Authenticated<User>, project: Project) -> laravel::Result<Json<Value>> {
    Ok(Json(match triage::listing(&project, &user).await {
        Ok(listing) => listing,
        Err(error) => json!({ "error": error.to_string() }),
    }))
}

#[laravel::input]
#[validate(anyone)]
pub struct BugReport {
    #[validate(required, max_length(200))]
    title: String,
    #[validate(required)]
    body: String,
}

/// Files the User's Bug report as an Issue of the Project's Tracker, waiting for Triage.
pub async fn store(
    Authenticated(user): Authenticated<User>,
    project: Project,
    Valid(input): Valid<BugReport>,
) -> laravel::Result<Redirect> {
    match triage::report(&user, &project, input.title.trim(), input.body.trim()).await {
        Ok(number) => inertia::flash(
            "notice",
            format!("Filed the Bug report as #{number} in {}.", project.name),
        )?,
        Err(error) => inertia::flash("error", format!("Loom couldn't file the Bug report: {error}"))?,
    }

    Ok(Redirect::back())
}
