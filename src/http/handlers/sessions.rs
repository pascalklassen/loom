use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use serde_json::json;

use crate::factory::commits;
use crate::models::{Effort, Map, Project, Session};
use crate::sessions::SessionHub;

pub async fn show(session: Session, hub: Inject<SessionHub>) -> laravel::Result<Page> {
    let project = match session.project_id {
        Some(project_id) => Project::find(project_id)
            .await?
            .map(|project| json!({ "id": project.id, "name": project.name })),
        None => None,
    };
    let effort = match session.effort_id {
        Some(effort_id) => Effort::find(effort_id).await?,
        None => None,
    };
    let details = session.details(effort.as_ref()).await?;
    let changes = session.changed_files().await?;
    let effort = effort.map(|effort| json!({ "id": effort.id, "title": effort.title }));
    let map = match session.map_id {
        Some(map_id) => Map::find(map_id)
            .await?
            .map(|map| json!({ "id": map.id, "title": map.title })),
        None => None,
    };
    let commit = commits::summary(&session).await?;

    Ok(inertia::render(
        "Sessions/Show",
        props! { session, project, effort, map, details, changes, commit, claude => hub.info(session.account_id) },
    ))
}

/// Ends the Session.
pub async fn destroy(session: Session, hub: Inject<SessionHub>) -> laravel::Result<Redirect> {
    hub.end(session.id).await?;

    Ok(Redirect::to(match (session.effort_id, session.map_id) {
        (Some(effort_id), _) => format!("/efforts/{effort_id}"),
        (None, Some(map_id)) => format!("/maps/{map_id}"),
        (None, None) => "/".to_owned(),
    }))
}
