use laravel::prelude::*;
use serde_json::json;

use crate::factory::{changes, efforts};
use crate::models::Ticket;

/// The Ticket's Change: its patch, and the files it changes.
pub async fn show(ticket: Ticket) -> laravel::Result<Json<serde_json::Value>> {
    let patch = efforts::ticket_change(&ticket).await?.unwrap_or_default();

    Ok(Json(json!({ "files": changes::summarise(&patch), "patch": patch })))
}
