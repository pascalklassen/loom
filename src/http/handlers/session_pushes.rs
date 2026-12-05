use laravel::prelude::*;

use super::back;
use crate::factory::commits;
use crate::models::Session;
use crate::sessions::SessionHub;

/// Pushes what the Chat's last Commit couldn't.
pub async fn store(session: Session, hub: Inject<SessionHub>) -> laravel::Result<Redirect> {
    back(commits::retry_push(&hub, &session).await)
}
