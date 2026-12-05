use laravel::prelude::*;
use serde_json::Value;

use crate::factory::commits;
use crate::models::Session;
use crate::sessions::SessionHub;

/// What the Commit dialog offers: every uncommitted file, with the Chat's own ticked.
pub async fn create(session: Session) -> laravel::Result<Json<Value>> {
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
pub async fn store(
    session: Session,
    hub: Inject<SessionHub>,
    Valid(input): Valid<NewCommit>,
) -> laravel::Result<Json<Value>> {
    if input.message.trim().is_empty() {
        laravel::validation::invalid!(message => "Write a commit message.");
    }

    Ok(Json(
        commits::commit(&hub, &session, &input.paths, &input.message, input.push).await?,
    ))
}
