use laravel::auth::Authenticated;
use laravel::prelude::*;

use super::back;
use crate::models::{Session, SessionPolicy, User};
use crate::sessions::SessionHub;

/// Stops the Session's current turn.
pub async fn store(
    Authenticated(user): Authenticated<User>,
    session: Session,
    hub: Inject<SessionHub>,
) -> laravel::Result<Redirect> {
    user.authorize(SessionPolicy::drive, &session).await?;
    back(hub.interrupt(session.id).await)
}
