use laravel::model::update;
use laravel::prelude::*;

use super::back;
use crate::factory::project_config::{self, CommitSetup};
use crate::models::Project;
use crate::sessions::SessionHub;

#[laravel::input]
#[validate(anyone)]
pub struct CommitSetupInput {
    style: Option<String>,
    model: Option<String>,
    #[validate(required)]
    place: Place,
}

/// Where the commit setup is kept.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize, laravel::Enum)]
#[serde(rename_all = "snake_case")]
enum Place {
    /// In Loom, for this machine alone, over what the Project's file says.
    Machine,
    /// In the Project's `.loom/config.yaml`, shared with everyone who works on it.
    File,
}

/// Sets how the Project's Commits are written: privately on this machine, which wins, or in its
/// `.loom/config.yaml`, which is shared with everyone who works on it.
pub async fn update(
    mut project: Project,
    hub: Inject<SessionHub>,
    Valid(input): Valid<CommitSetupInput>,
) -> laravel::Result<Redirect> {
    let given = |value: Option<String>| value.filter(|value| !value.trim().is_empty());
    let setup = CommitSetup {
        style: given(input.style),
        model: given(input.model).map(|model| model.trim().to_owned()),
    };

    if input.place == Place::File {
        let written = project_config::write_commit(std::path::Path::new(&project.path), &setup).await;

        if let Err(error) = written {
            return back(Err(laravel::Error::msg(format!(
                "Loom couldn't write .loom/config.yaml: {error}"
            ))));
        }
    } else {
        update!(project {
            commit_style: setup.style,
            commit_model: setup.model,
        })
        .await?;
    }

    hub.changed("projects", project.id, None);

    Ok(Redirect::back())
}
