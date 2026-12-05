use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use serde_json::json;

use crate::factory::{commits, retros, triage};
use crate::models::session::kind;
use crate::models::{Effort, Map, Project, Retro, Session};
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
    let triage = triage::of_session(&session).await?;
    let retro = retros::of_session(&session).await?;
    // A Chat lists the Retros that looked back on it, and offers one where it could file somewhere.
    let (retros, can_retro) = match session.kind.as_str() {
        kind::CHAT => {
            let chat_project = match session.project_id {
                Some(project_id) => Project::find(project_id).await?,
                None => None,
            };

            (
                retros::of_chat(session.id).await?,
                retros::can_file(chat_project.as_ref()).await?,
            )
        }
        _ => (Vec::new(), false),
    };

    Ok(inertia::render(
        "Sessions/Show",
        props! {
            session, project, effort, map, triage, retro, retros, can_retro, details, changes, commit,
            claude => hub.info(session.account_id),
        },
    ))
}

/// Ends the Session. A Triage Session's Triage ends with it, and a Retro's proposed Issues no
/// longer wait.
pub async fn destroy(session: Session, hub: Inject<SessionHub>) -> laravel::Result<Redirect> {
    hub.end(session.id).await?;
    triage::session_ended(&session).await?;
    retros::session_ended(&session).await?;

    let retro = match session.kind.as_str() {
        kind::RETRO => Retro::first_where(Retro::session_id.eq(session.id)).await?,
        _ => None,
    };

    // An ended Retro goes back to the Chat it looked back on.
    if let Some(chat_session_id) = retro.as_ref().and_then(|retro| retro.chat_session_id) {
        return Ok(Redirect::to(format!("/sessions/{chat_session_id}")));
    }

    let looked_back_on = retro.and_then(|retro| retro.effort_id);

    Ok(Redirect::to(
        match (session.effort_id.or(looked_back_on), session.map_id, session.project_id) {
            (Some(effort_id), _, _) => format!("/efforts/{effort_id}"),
            (None, Some(map_id), _) => format!("/maps/{map_id}"),
            (None, None, Some(project_id)) if session.kind == kind::TRIAGE => {
                format!("/projects/{project_id}")
            }
            (None, None, _) => "/".to_owned(),
        },
    ))
}
