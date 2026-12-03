use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use serde_json::json;

use crate::models::{Account, ChangedFile, Effort, Project, Session, Ticket};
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
    let details = details(&session, effort.as_ref()).await?;
    let changes = changes(&session).await?;
    let effort = effort.map(|effort| json!({ "id": effort.id, "title": effort.title }));

    Ok(inertia::render(
        "Sessions/Show",
        props! { session, project, effort, details, changes, claude => hub.info(session.account_id) },
    ))
}

/// The files of a Session's Change, and whether Loom kept it at all.
pub async fn changes(session: &Session) -> laravel::Result<serde_json::Value> {
    Ok(json!({ "kept": session.change_kept, "files": ChangedFile::listed(session.id).await? }))
}

/// What a Session's side panel tells about it beyond the Session itself: the Account it runs
/// under, and the branch of the Worktree an Effort Session works in.
pub async fn details(session: &Session, effort: Option<&Effort>) -> laravel::Result<serde_json::Value> {
    let account = match session.account_id {
        Some(account_id) => Account::find(account_id).await?.map(|account| account.name),
        None => None,
    };
    let ticket_branch = match session.ticket_id {
        Some(ticket_id) => Ticket::find(ticket_id).await?.and_then(|ticket| ticket.branch),
        None => None,
    };
    let branch = ticket_branch.or_else(|| effort.map(|effort| effort.branch.clone()));

    Ok(json!({ "account": account, "branch": branch }))
}

/// Ends the Session.
pub async fn destroy(session: Session, hub: Inject<SessionHub>) -> laravel::Result<Redirect> {
    hub.end(session.id).await?;

    Ok(Redirect::to(match session.effort_id {
        Some(effort_id) => format!("/efforts/{effort_id}"),
        None => "/".to_owned(),
    }))
}
