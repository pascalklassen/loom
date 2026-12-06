use laravel::auth::Authenticated;
use laravel::inertia;
use laravel::prelude::*;
use serde_json::{Value, json};

use crate::factory::commits;
use crate::models::{Session, SessionPolicy, User};
use crate::sessions::SessionHub;

/// What the Commit dialog offers: every uncommitted file, with the Chat's own ticked.
pub async fn create(Authenticated(user): Authenticated<User>, session: Session) -> laravel::Result<Json<Value>> {
    user.authorize(SessionPolicy::drive, &session).await?;
    Ok(Json(commits::offered(&session).await?))
}

#[laravel::input]
#[validate(anyone)]
pub struct NewCommit {
    #[validate(required)]
    paths: Vec<String>,
    #[validate(required)]
    message: String,
    /// Whether git pushes the commit too; SVN publishes with every commit.
    #[serde(default)]
    push: bool,
}

/// Commits the ticked files of the Chat's Project with the approved message, and publishes them.
/// The Commit dialog reads what happened from the `commit` flash: the new revision, or why there is none
/// or why it isn't published.
pub async fn store(
    Authenticated(user): Authenticated<User>,
    session: Session,
    hub: Inject<SessionHub>,
    Valid(input): Valid<NewCommit>,
) -> laravel::Result<Redirect> {
    user.authorize(SessionPolicy::drive, &session).await?;
    if input.message.trim().is_empty() {
        laravel::validation::invalid!(message => "Write a commit message.");
    }

    let approved = commits::Approved {
        paths: &input.paths,
        message: &input.message,
        push: input.push,
    };
    let outcome = match commits::commit(&hub, &session, &approved).await {
        Ok(outcome) => outcome,
        Err(error) => json!({ "revision": null, "error": error.to_string() }),
    };

    inertia::flash("commit", outcome)?;

    Ok(Redirect::back())
}
