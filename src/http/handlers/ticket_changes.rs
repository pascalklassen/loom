use laravel::auth::Authenticated;
use laravel::prelude::*;

use crate::factory::{changes, efforts};
use crate::models::{Effort, EffortPolicy, Ticket, User};

/// The Ticket's Change: each file it changes, with its part of the patch.
pub async fn show(
    Authenticated(user): Authenticated<User>,
    ticket: Ticket,
) -> laravel::Result<Json<serde_json::Value>> {
    user.authorize(EffortPolicy::drive, &Effort::find_or_fail(ticket.effort_id).await?)
        .await?;
    let patch = efforts::ticket_change(&ticket).await?.unwrap_or_default();

    Ok(Json(changes::shown(&patch)))
}
