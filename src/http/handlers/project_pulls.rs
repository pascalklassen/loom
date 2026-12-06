use laravel::auth::Authenticated;
use laravel::prelude::*;

use super::back;
use crate::factory::checkout;
use crate::models::{Project, User};
use crate::sessions::SessionHub;

/// Brings the Project's checkout level with its remote. Conflicts go to a new Chat, which opens.
pub async fn store(
    Authenticated(user): Authenticated<User>,
    project: Project,
    hub: Inject<SessionHub>,
) -> laravel::Result<Redirect> {
    match checkout::pull(&hub, &user, &project).await {
        Ok(Some(resolver)) => Ok(Redirect::to(format!("/sessions/{}", resolver.id))),
        outcome => back(outcome.map(drop)),
    }
}
