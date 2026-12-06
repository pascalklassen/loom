use laravel::auth::Authenticated;
use laravel::prelude::*;

use super::back;
use crate::factory::commits;
use crate::models::{Session, SessionPolicy, User};
use crate::sessions::SessionHub;

/// Brings the Chat's Project level with its remote after a publish it refused.
pub async fn store(
    Authenticated(user): Authenticated<User>,
    session: Session,
    hub: Inject<SessionHub>,
) -> laravel::Result<Redirect> {
    user.authorize(SessionPolicy::drive, &session).await?;
    back(commits::pull(&hub, &session).await)
}
