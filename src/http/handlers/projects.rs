use laravel::auth::Authenticated;
use laravel::config::Section;
use laravel::inertia::{self, Page, props};
use laravel::model::create;
use laravel::prelude::*;
use serde_json::json;

use crate::config::loom::Loom;
use crate::factory::github::Identity;
use crate::factory::{checkout, commits, efforts, git, project_config, releases, snapshots};
use crate::models::project::snapshot_state;
use crate::models::release::state as release_state;
use crate::models::session::kind;
use crate::models::{Effort, Map, Profile, Project, Release, Session, Triage, User};
use crate::rules::PathsInsideTheFolder;
use crate::sessions::SessionHub;

pub async fn index(Authenticated(user): Authenticated<User>) -> laravel::Result<Page> {
    let mut projects = Vec::new();

    for project in Project::query().order_by(Project::name.asc()).get().await? {
        let efforts_count = Effort::query()
            .filter(Effort::user_id.eq(user.id) & Effort::project_id.eq(project.id))
            .count()
            .await?;
        let chats_count = Session::query()
            .filter(Session::user_id.eq(user.id) & Session::project_id.eq(project.id) & Session::kind.eq(kind::CHAT))
            .count()
            .await?;

        projects.push(json!({
            "id": project.id,
            "name": project.name,
            "path": project.path,
            "efforts_count": efforts_count,
            "chats_count": chats_count,
        }));
    }

    Ok(inertia::render("Projects/Index", props! { projects }))
}

#[laravel::input]
#[validate(anyone)]
pub struct NewProject {
    #[validate(required)]
    path: String,
    name: Option<String>,
    /// What a Folder Project's Snapshots hold; none leaves its `.loom/config.yaml` as it is, and
    /// an empty list means everything.
    #[validate(PathsInsideTheFolder)]
    snapshot_paths: Option<Vec<String>>,
}

/// Registers a folder as a Project: the root of the git repository it is in, or else the folder
/// itself as a Folder Project, whose first Snapshot is then taken in the background.
pub async fn store(
    hub: Inject<SessionHub>,
    loom: Section<Loom>,
    Valid(input): Valid<NewProject>,
) -> laravel::Result<Redirect> {
    let given = input.path.trim().trim_matches('"');

    if !std::path::Path::new(given).is_dir() {
        laravel::validation::invalid!(path => "This folder doesn't exist on this machine.");
    }

    let (path, git_dir) = match git::toplevel(given).await {
        Some(toplevel) => (toplevel, None),
        None => {
            let folder = std::path::absolute(given)?
                .display()
                .to_string()
                .trim_end_matches(['/', '\\'])
                .to_owned();
            let git_dir = snapshots::new_git_dir(&loom, &folder)?;

            (folder, Some(git_dir))
        }
    };

    if Project::first_where(Project::path.eq(&path)).await?.is_some() {
        laravel::validation::invalid!(path => "This folder is already a Project.");
    }

    let folder = path.rsplit(['/', '\\']).next().unwrap_or(&path).to_owned();
    let name = input.name.filter(|name| !name.trim().is_empty()).unwrap_or(folder);
    let snapshot_state = git_dir.is_some().then(|| snapshot_state::TAKING.to_owned());

    if git_dir.is_some()
        && let Some(paths) = &input.snapshot_paths
    {
        project_config::write_snapshot_paths(std::path::Path::new(&path), paths).await?;
    }

    let project = create!(Project {
        name: name,
        path: path,
        git_dir: git_dir,
        snapshot_state: snapshot_state,
    })
    .await?;
    hub.changed("projects", project.id, None);

    if project.is_folder() {
        snapshots::take_in_background(project.clone());
    }

    Ok(Redirect::to(format!("/projects/{}", project.id)))
}

pub async fn show(
    Authenticated(user): Authenticated<User>,
    project: Project,
    hub: Inject<SessionHub>,
) -> laravel::Result<Page> {
    let config = project_config::load(&project).await;

    let chats = Session::query()
        .filter(Session::user_id.eq(user.id) & Session::project_id.eq(project.id) & Session::kind.eq(kind::CHAT))
        .order_by(Session::updated_at.desc())
        .get()
        .await?;

    let mut listed = Vec::new();

    for effort in Effort::query()
        .filter(Effort::user_id.eq(user.id) & Effort::project_id.eq(project.id))
        .order_by(Effort::id.desc())
        .get()
        .await?
    {
        listed.push(json!({
            "id": effort.id,
            "title": effort.title,
            "route": effort.route,
            "stage": effort.stage,
            "blocked": effort.blocked,
            "ended": effort.ended_at.is_some(),
            "needs_you": efforts::needs_you(&effort).await?,
            "updated_at": effort.updated_at,
        }));
    }

    let maps: Vec<_> = Map::query()
        .filter(Map::user_id.eq(user.id) & Map::project_id.eq(project.id))
        .order_by(Map::id.desc())
        .get()
        .await?
        .into_iter()
        .map(|map| {
            json!({
                "id": map.id,
                "title": map.title,
                "state": map.state,
                "ended": map.ended_at.is_some(),
                "updated_at": map.updated_at,
            })
        })
        .collect();

    let unavailable = releases::unavailable(&config);
    let next = match (&config.versioning, releases::open_release(project.id).await?) {
        (Some(versioning), None) if unavailable.is_none() => Some(
            releases::preview(&project, &config, versioning)
                .await
                .map_err(|error| error.to_string()),
        ),
        _ => None,
    };
    let history = Release::query()
        .filter(Release::project_id.eq(project.id) & Release::state.ne(release_state::ENDED))
        .order_by(Release::id.desc())
        .limit(30)
        .get()
        .await?;

    let project_for_checkout = project.clone();
    let viewer = Identity::of(&user);

    Ok(inertia::render(
        "Projects/Show",
        props! {
            project => json!({
                "id": project.id,
                "name": project.name,
                "path": project.path,
                "folder": project.is_folder(),
                "snapshot": project.snapshot_state.as_ref().map(|state| json!({
                    "state": state,
                    "error": project.snapshot_error,
                })),
                "efforts_refused": project.efforts_refused(),
                "version_control": crate::folders::version_control(std::path::Path::new(&project.path)),
                "commit": {
                    "style": project.commit_style,
                    "model": project.commit_model,
                    "default_model": commits::DEFAULT_MODEL,
                },
            }),
            checkout => inertia::defer(async move || {
                Ok::<_, laravel::Error>(checkout::standing(&project_for_checkout, &viewer).await)
            }),
            config,
            chats,
            efforts => listed,
            maps,
            releases => json!({
                "next": next.as_ref().and_then(|next| next.as_ref().ok()),
                "next_error": next.and_then(Result::err),
                "unavailable": unavailable,
                "history": history,
            }),
            claude => hub.info(Profile::current_id(user.id).await?),
        },
    ))
}

/// Removes the Project from Loom. The repository or folder itself is left alone.
pub async fn destroy(project: Project, hub: Inject<SessionHub>) -> laravel::Result<Redirect> {
    if project.has_open_work().await? {
        inertia::flash(
            "error",
            "This Project still has open work: its Chats, Efforts, Maps, Triages and Releases must end first.",
        )?;

        return Ok(Redirect::back());
    }

    let project_id = project.id;

    Session::query()
        .filter(Session::project_id.eq(project_id))
        .delete()
        .await?;
    Effort::query()
        .filter(Effort::project_id.eq(project_id))
        .delete()
        .await?;
    Map::query().filter(Map::project_id.eq(project_id)).delete().await?;
    Triage::query()
        .filter(Triage::project_id.eq(project_id))
        .delete()
        .await?;
    Release::query()
        .filter(Release::project_id.eq(project_id))
        .delete()
        .await?;
    snapshots::forget(&project).await;
    project.delete().await?;
    hub.changed("projects", project_id, None);

    Ok(Redirect::to("/projects"))
}
