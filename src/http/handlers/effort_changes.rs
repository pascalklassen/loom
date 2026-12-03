use laravel::prelude::*;

use crate::factory::{changes, efforts};
use crate::models::Effort;

/// The Effort's Change: each file it changes, with its part of the patch.
pub async fn show(effort: Effort) -> laravel::Result<Json<serde_json::Value>> {
    let patch = efforts::change(&effort).await?.unwrap_or_default();

    Ok(Json(changes::shown(&patch)))
}
