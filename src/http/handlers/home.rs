use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;

use crate::models::{Profile, Project, User};
use crate::sessions::SessionHub;

pub async fn show(Authenticated(user): Authenticated<User>, hub: Inject<SessionHub>) -> laravel::Result<Page> {
    let projects = Project::query().order_by(Project::name.asc()).get().await?;

    Ok(inertia::render(
        "Home",
        props! { projects, claude => hub.info(Profile::current_id(user.id).await?) },
    ))
}
