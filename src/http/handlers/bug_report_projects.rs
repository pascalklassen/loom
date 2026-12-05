use laravel::prelude::*;
use serde_json::{Value, json};

use crate::factory::triage;
use crate::models::Project;

/// The Projects a Bug report can be filed in, those whose Tracker is GitHub, each with whether it
/// is Loom itself.
pub async fn index() -> laravel::Result<Json<Value>> {
    let mut projects = Vec::new();

    for project in Project::query().order_by(Project::name.asc()).get().await? {
        let Ok(config) = triage::github_tracker(&project).await else {
            continue;
        };
        let loom = triage::is_loom(config.github_url.as_deref());

        projects.push(json!({ "id": project.id, "name": project.name, "loom": loom }));
    }

    Ok(Json(json!({ "projects": projects })))
}
