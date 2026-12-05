use laravel::prelude::*;

use super::back;
use crate::factory::checkout;
use crate::models::Project;
use crate::sessions::SessionHub;

/// Brings the Project's checkout level with its remote. Conflicts go to a new Chat, which opens.
pub async fn store(project: Project, hub: Inject<SessionHub>) -> laravel::Result<Redirect> {
    match checkout::pull(&hub, &project).await {
        Ok(Some(resolver)) => Ok(Redirect::to(format!("/sessions/{}", resolver.id))),
        outcome => back(outcome.map(drop)),
    }
}
