use laravel::auth::Authenticated;
use laravel::prelude::*;

use super::back;
use crate::factory::commits;
use crate::models::{Session, SessionPolicy, User};
use crate::sessions::SessionHub;

/// Pushes what the Chat's last Commit couldn't.
pub async fn store(
    Authenticated(user): Authenticated<User>,
    session: Session,
    hub: Inject<SessionHub>,
) -> laravel::Result<Redirect> {
    user.authorize(SessionPolicy::drive, &session).await?;
    back(commits::retry_push(&hub, &session).await)
}
