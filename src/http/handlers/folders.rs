use std::time::Duration;

use laravel::config::Section;
use laravel::prelude::*;
use serde_json::{Value, json};

use crate::config::loom::{Loom, user_home};
use crate::folders;
use crate::models::Project;

#[laravel::query]
pub struct Listing {
    path: Option<String>,
}

/// The folder browser's view of this machine: without a path, the places to start from; with an
/// absolute path, the names of the folders one level inside it, the version control the folder is
/// under, and which of its folders are roots of one.
pub async fn index(loom: Section<Loom>, Query(listing): Query<Listing>) -> laravel::Result<Json<Value>> {
    let Some(path) = listing.path else {
        return Ok(Json(json!({ "shortcuts": shortcuts().await? })));
    };

    let path = path.trim().trim_matches('"').to_owned();
    let timeout = Duration::from_millis(loom.folder_timeout_ms);

    Ok(Json(match folders::list(&path, timeout).await {
        Ok(listed) => {
            let roots: serde_json::Map<String, Value> = folders::version_control_roots(&path, &listed, timeout)
                .await
                .into_iter()
                .map(|(name, vcs)| (name, json!(vcs)))
                .collect();

            json!({
                "path": path,
                "folders": listed,
                "version_control": folders::version_control(std::path::Path::new(&path)),
                "roots": roots,
                "error": null,
            })
        }
        Err(error) => json!({ "path": path, "folders": null, "error": error }),
    }))
}

async fn shortcuts() -> laravel::Result<Vec<Value>> {
    let mut shortcuts: Vec<Value> = folders::drives()
        .into_iter()
        .map(|drive| json!({ "kind": "drive", "name": drive.trim_end_matches(['\\', '/']), "path": drive }))
        .collect();

    if let Some(home) = user_home() {
        shortcuts.push(json!({ "kind": "home", "name": "Home", "path": home.to_string_lossy() }));
    }

    for project in Project::query().order_by(Project::name.asc()).get().await? {
        shortcuts.push(json!({ "kind": "project", "name": project.name, "path": project.path }));
    }

    Ok(shortcuts)
}
