use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use serde_json::json;

use super::back;
use crate::factory::project_config;
use crate::factory::releases::{self, Override};
use crate::factory::versioning::{Bump, Version};
use crate::models::release::state;
use crate::models::{GateRun, Project, Release, ReleasePolicy, User};

#[laravel::input]
#[validate(anyone)]
pub struct Wanted {
    #[validate(one_of("none", "patch", "minor", "major"))]
    bump: Option<String>,
    version: Option<String>,
    notes: Option<String>,
}

/// The Bump or Version the user asked for, refused as a validation error when it can't follow
/// the Project's current Version.
async fn wanted(project: &Project, input: &Wanted) -> laravel::Result<Override> {
    let version = match input
        .version
        .as_deref()
        .map(str::trim)
        .filter(|version| !version.is_empty())
    {
        Some(text) => {
            let Some(version) = Version::parse(text) else {
                laravel::validation::invalid!(version => "Write the Version as three numbers, such as 1.4.0.");
            };
            let config = project_config::load(project).await;

            if let Some(versioning) = &config.versioning {
                let preview = releases::preview(project, &config, versioning).await?;

                if let Some(refusal) = releases::refuse_version(&preview, version) {
                    laravel::validation::invalid!(version => refusal);
                }
            }

            Some(version)
        }
        None => None,
    };

    Ok(Override {
        bump: input.bump.as_deref().and_then(Bump::parse),
        version,
    })
}

/// Prepares the Project's next Release as a Draft.
pub async fn store(
    Authenticated(user): Authenticated<User>,
    project: Project,
    Valid(input): Valid<Wanted>,
) -> laravel::Result<Redirect> {
    let wanted = wanted(&project, &input).await?;

    match releases::cut(&user, &project, wanted).await {
        Ok(release) => Ok(Redirect::to(format!("/releases/{}", release.id))),
        Err(error) => back(Err(error)),
    }
}

pub async fn show(Authenticated(user): Authenticated<User>, release: Release) -> laravel::Result<Page> {
    let project = Project::find_or_fail(release.project_id).await?;
    let config = project_config::load(&project).await;
    let efforts: Vec<_> = releases::efforts_of(release.id)
        .await?
        .into_iter()
        .map(|effort| {
            json!({
                "id": effort.id,
                "title": effort.spec_title.unwrap_or(effort.title),
                "bump": effort.bump,
                "pr_url": effort.pr_url,
                "mine": effort.user_id == user.id,
            })
        })
        .collect();
    let gate_runs = GateRun::query()
        .filter(GateRun::release_id.eq(release.id))
        .order_by(GateRun::id.desc())
        .limit(30)
        .get()
        .await?;
    let current = match &config.versioning {
        Some(versioning) if release.state == state::DRAFT => releases::preview(&project, &config, versioning)
            .await
            .ok()
            .map(|preview| preview.current),
        _ => None,
    };
    // Artifacts a workflow builds on the tag are only linked, from the tag's Actions runs.
    let actions_url = match (&config.github_url, &release.tag) {
        (Some(repository), Some(tag)) if release.tagged => Some(format!("{repository}/actions?query=branch%3A{tag}")),
        _ => None,
    };
    let gates: Vec<_> = config
        .gates_for("release")
        .into_iter()
        .chain(config.gates_for("merge"))
        .collect();

    Ok(inertia::render(
        "Releases/Show",
        props! {
            mine => release.user_id == user.id,
            release,
            project => json!({
                "id": project.id,
                "name": project.name,
                "base_branch": config.base_branch,
            }),
            versioning => config.versioning,
            current,
            efforts,
            gates,
            actions_url,
            artifacts => config.artifacts,
            gate_runs,
        },
    ))
}

/// Changes a Draft's notes, or its Version through a Bump or by hand.
pub async fn update(
    Authenticated(user): Authenticated<User>,
    release: Release,
    Valid(input): Valid<Wanted>,
) -> laravel::Result<Redirect> {
    user.authorize(ReleasePolicy::drive, &release).await?;
    let project = Project::find_or_fail(release.project_id).await?;
    let wanted = wanted(&project, &input).await?;

    back(releases::revise(release, input.notes, wanted).await)
}

/// Ends a Release that hasn't gone out.
pub async fn destroy(Authenticated(user): Authenticated<User>, release: Release) -> laravel::Result<Redirect> {
    user.authorize(ReleasePolicy::drive, &release).await?;
    back(releases::end(release).await)
}
