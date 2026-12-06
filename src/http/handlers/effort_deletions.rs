use laravel::auth::Authenticated;
use laravel::prelude::*;

use crate::factory::efforts;
use crate::models::{Effort, EffortPolicy, Retro, Session, Ticket, User};

/// Deletes the Effort: Ends it if it isn't over yet, then forgets it for good.
pub async fn store(
    Authenticated(user): Authenticated<User>,
    effort: Effort,
    request: Request,
) -> laravel::Result<Redirect> {
    user.authorize(EffortPolicy::drive, &effort).await?;
    if effort.busy.is_some() {
        return super::back(Err(laravel::Error::msg("Loom is still busy with this Effort.")));
    }

    let gone = pages_of(&effort).await?;

    if let Err(error) = efforts::delete(effort.id).await {
        return super::back(Err(error));
    }

    Ok(super::away_from(
        &request,
        &gone,
        &format!("/projects/{}", effort.project_id),
    ))
}

/// The pages that go with the Effort: its own, its Sessions' and its Retros', and its Tickets'.
async fn pages_of(effort: &Effort) -> laravel::Result<Vec<String>> {
    let sessions = Session::query()
        .filter(Session::effort_id.eq(effort.id))
        .get()
        .await?
        .into_iter()
        .map(|session| session.id);
    let retros = Retro::query()
        .filter(Retro::effort_id.eq(effort.id))
        .get()
        .await?
        .into_iter()
        .map(|retro| retro.session_id);
    let tickets = Ticket::query()
        .filter(Ticket::effort_id.eq(effort.id))
        .get()
        .await?
        .into_iter()
        .map(|ticket| format!("/tickets/{}", ticket.id));

    Ok(std::iter::once(format!("/efforts/{}", effort.id))
        .chain(sessions.chain(retros).map(|id| format!("/sessions/{id}")))
        .chain(tickets)
        .collect())
}
