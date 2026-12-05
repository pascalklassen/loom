use laravel::inertia;
use laravel::model::update;
use laravel::prelude::*;

use crate::factory::{project_config, snapshots};
use crate::models::Project;
use crate::models::project::snapshot_state;
use crate::sessions::SessionHub;

#[laravel::input]
#[validate(anyone)]
pub struct SnapshotPaths {
    /// Paths inside the Project's folder; none means everything.
    paths: Vec<String>,
}

/// Writes what a Folder Project's Snapshots hold into its `.loom/config.yaml`, and takes a
/// Snapshot of that.
pub async fn update(
    mut project: Project,
    hub: Inject<SessionHub>,
    Valid(input): Valid<SnapshotPaths>,
) -> laravel::Result<Redirect> {
    if !project.is_folder() {
        inertia::flash("error", "Only a Folder Project has Snapshot paths.")?;

        return Ok(Redirect::back());
    }

    if !input.paths.iter().all(|path| project_config::names_a_path_inside(path)) {
        laravel::validation::invalid!(paths => "Choose only paths inside the Project's folder.");
    }

    project_config::write_snapshot_paths(
        std::path::Path::new(&project.path),
        &project_config::tidy_snapshot_paths(&input.paths),
    )
    .await?;

    // Until a Snapshot has been taken whole, Efforts wait for this one.
    if project.snapshot_state.as_deref() != Some(snapshot_state::DONE) {
        update!(project {
            snapshot_state: snapshot_state::TAKING,
            snapshot_error: None::<String>,
        })
        .await?;
    }

    hub.changed("projects", project.id);
    snapshots::take_in_background(project);

    Ok(Redirect::back())
}
