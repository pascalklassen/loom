use laravel::prelude::*;

use super::back;
use crate::models::Session;
use crate::sessions::SessionHub;

/// Stops the Session's current turn.
pub async fn store(session: Session, hub: Inject<SessionHub>) -> laravel::Result<Redirect> {
    back(hub.interrupt(session.id).await)
}
