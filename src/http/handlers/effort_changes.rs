use laravel::prelude::*;
use serde_json::json;

use crate::factory::{changes, efforts};
use crate::models::Effort;

/// The Effort's Change: its patch, and the files it changes.
pub async fn show(effort: Effort) -> laravel::Result<Json<serde_json::Value>> {
    let patch = efforts::change(&effort).await?.unwrap_or_default();

    Ok(Json(json!({ "files": changes::summarise(&patch), "patch": patch })))
}
