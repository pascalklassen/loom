use laravel::prelude::*;

use crate::factory::{changes, efforts};
use crate::models::Ticket;

/// The Ticket's Change: each file it changes, with its part of the patch.
pub async fn show(ticket: Ticket) -> laravel::Result<Json<serde_json::Value>> {
    let patch = efforts::ticket_change(&ticket).await?.unwrap_or_default();

    Ok(Json(changes::shown(&patch)))
}
