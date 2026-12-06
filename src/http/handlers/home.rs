use laravel::inertia::{self, Page, props};
use laravel::prelude::*;

use crate::models::{Profile, Project};
use crate::sessions::SessionHub;

pub async fn show(hub: Inject<SessionHub>) -> laravel::Result<Page> {
    let projects = Project::query().order_by(Project::name.asc()).get().await?;

    Ok(inertia::render(
        "Home",
        props! { projects, claude => hub.info(Profile::current_id().await?) },
    ))
}
