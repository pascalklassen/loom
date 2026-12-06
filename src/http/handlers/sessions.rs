use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use serde_json::json;

use crate::factory::{commits, retros, triage};
use crate::models::session::kind;
use crate::models::{Effort, Map, Project, Session, SessionPolicy, User};
use crate::sessions::SessionHub;

pub async fn show(
    Authenticated(user): Authenticated<User>,
    session: Session,
    hub: Inject<SessionHub>,
) -> laravel::Result<Page> {
    user.authorize(SessionPolicy::drive, &session).await?;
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
    let triage = triage::of_session(&session).await?;
    let retro = retros::of_session(&session).await?;
    let (retros, can_retro) = retros::of_chat(&session).await?;

    Ok(inertia::render(
        "Sessions/Show",
        props! {
            session, project, effort, map, triage, retro, retros, can_retro, details, changes, commit,
            claude => hub.info(session.profile_id),
        },
    ))
}

/// Ends the Session. A Triage Session's Triage ends with it, and a Retro's proposed Issues no
/// longer wait.
pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    session: Session,
    hub: Inject<SessionHub>,
) -> laravel::Result<Redirect> {
    user.authorize(SessionPolicy::drive, &session).await?;
    hub.end(session.id).await?;
    triage::session_ended(&session).await?;
    retros::session_ended(&session).await?;

    if let Some(looked_back_on) = retros::return_to(&session).await? {
        return Ok(Redirect::to(looked_back_on));
    }

    Ok(Redirect::to(
        match (session.effort_id, session.map_id, session.project_id) {
            (Some(effort_id), _, _) => format!("/efforts/{effort_id}"),
            (None, Some(map_id), _) => format!("/maps/{map_id}"),
            (None, None, Some(project_id)) if session.kind == kind::TRIAGE => {
                format!("/projects/{project_id}")
            }
            (None, None, _) => "/".to_owned(),
        },
    ))
}
