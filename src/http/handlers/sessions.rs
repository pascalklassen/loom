use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use serde_json::json;

use crate::models::{Account, Effort, Project, Session};
use crate::sessions::SessionHub;

pub async fn show(session: Session, hub: Inject<SessionHub>) -> laravel::Result<Page> {
    let project = match session.project_id {
        Some(project_id) => Project::find(project_id)
            .await?
            .map(|project| json!({ "id": project.id, "name": project.name })),
        None => None,
    };
    let effort = match session.effort_id {
        Some(effort_id) => Effort::find(effort_id)
            .await?
            .map(|effort| json!({ "id": effort.id, "title": effort.title })),
        None => None,
    };

    let account = match session.account_id {
        Some(account_id) => Account::find(account_id).await?.map(|account| account.name),
        None => None,
    };

    Ok(inertia::render(
        "Sessions/Show",
        props! { session, project, effort, account, claude => hub.info(session.account_id) },
    ))
}

/// Ends the Session.
pub async fn destroy(session: Session, hub: Inject<SessionHub>) -> laravel::Result<Redirect> {
    hub.end(session.id).await?;

    Ok(Redirect::to(match session.effort_id {
        Some(effort_id) => format!("/efforts/{effort_id}"),
        None => "/".to_owned(),
    }))
}
