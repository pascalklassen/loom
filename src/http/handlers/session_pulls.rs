use laravel::prelude::*;

use super::back;
use crate::factory::commits;
use crate::models::Session;
use crate::sessions::SessionHub;

/// Brings the Chat's Project level with its remote after a publish it refused.
pub async fn store(session: Session, hub: Inject<SessionHub>) -> laravel::Result<Redirect> {
    back(commits::pull(&hub, &session).await)
}
