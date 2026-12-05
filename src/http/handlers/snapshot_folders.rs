use std::time::Duration;

use laravel::config::Section;
use laravel::prelude::*;
use serde_json::{Value, json};

use crate::config::loom::Loom;
use crate::factory::snapshots;

#[laravel::query]
pub struct Listing {
    /// The folder a Snapshot is taken of. A folder rather than a Project, as the paths are chosen
    /// while it is being registered.
    root: String,
    /// Relative to the root; none is the root itself.
    path: Option<String>,
}

/// The names of the folders one level inside a path of a folder that a Snapshot of it could hold.
pub async fn index(loom: Section<Loom>, Query(listing): Query<Listing>) -> laravel::Result<Json<Value>> {
    let root = listing.root.trim().trim_matches('"').to_owned();
    let path = listing.path.unwrap_or_default().trim().to_owned();
    let timeout = Duration::from_millis(loom.folder_timeout_ms);

    Ok(Json(match snapshots::folders_to_offer(&root, &path, timeout).await {
        Ok(folders) => json!({ "path": path, "folders": folders, "error": null }),
        Err(error) => json!({ "path": path, "folders": null, "error": error }),
    }))
}
