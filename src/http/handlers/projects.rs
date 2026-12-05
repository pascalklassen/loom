use laravel::inertia::{self, Page, props};
use laravel::model::create;
use laravel::prelude::*;
use serde_json::json;

use crate::factory::{efforts, git, project_config, releases};
use crate::models::release::state as release_state;
use crate::models::session::{kind, state};
use crate::models::{Account, Effort, Project, Release, Session};
use crate::sessions::SessionHub;

pub async fn index() -> laravel::Result<Page> {
    let mut projects = Vec::new();

    for project in Project::query().order_by(Project::name.asc()).get().await? {
        let efforts_count = Effort::query()
            .filter(Effort::project_id.eq(project.id))
            .count()
            .await?;
        let chats_count = Session::query()
            .filter(Session::project_id.eq(project.id) & Session::kind.eq(kind::CHAT))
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
}

/// Registers a local git repository as a Project.
pub async fn store(hub: Inject<SessionHub>, Valid(input): Valid<NewProject>) -> laravel::Result<Redirect> {
    let Some(path) = git::toplevel(input.path.trim().trim_matches('"')).await else {
        laravel::validation::invalid!(path => "This folder is not a git repository on this machine.");
    };

    if Project::first_where(Project::path.eq(&path)).await?.is_some() {
        laravel::validation::invalid!(path => "This repository is already a Project.");
    }

    let folder = path.rsplit(['/', '\\']).next().unwrap_or(&path).to_owned();
    let name = input.name.filter(|name| !name.trim().is_empty()).unwrap_or(folder);

    let project = create!(Project { name: name, path: path }).await?;
    hub.changed("projects", project.id);

    Ok(Redirect::to(format!("/projects/{}", project.id)))
}

pub async fn show(project: Project, hub: Inject<SessionHub>) -> laravel::Result<Page> {
    let config = project_config::load(&project.path).await;

    let chats = Session::query()
        .filter(Session::project_id.eq(project.id) & Session::kind.eq(kind::CHAT))
        .order_by(Session::updated_at.desc())
        .get()
        .await?;

    let mut listed = Vec::new();

    for effort in Effort::query()
        .filter(Effort::project_id.eq(project.id))
        .order_by(Effort::id.desc())
        .get()
        .await?
    {
        listed.push(json!({
            "id": effort.id,
            "title": effort.title,
            "stage": effort.stage,
            "ended": effort.ended_at.is_some(),
            "needs_you": efforts::needs_you(&effort).await?,
            "updated_at": effort.updated_at,
        }));
    }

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

    Ok(inertia::render(
        "Projects/Show",
        props! {
            project => json!({ "id": project.id, "name": project.name, "path": project.path }),
            config,
            chats,
            efforts => listed,
            releases => json!({
                "next": next.as_ref().and_then(|next| next.as_ref().ok()),
                "next_error": next.and_then(Result::err),
                "unavailable": unavailable,
                "history": history,
            }),
            claude => hub.info(Account::current_id().await?),
        },
    ))
}

/// Removes the Project from Loom. The repository itself is left alone.
pub async fn destroy(project: Project, hub: Inject<SessionHub>) -> laravel::Result<Redirect> {
    let open = Session::query()
        .filter(Session::project_id.eq(project.id) & Session::state.ne(state::ENDED))
        .count()
        .await?;

    if open > 0 {
        inertia::flash("error", format!("End this Project's {open} open Sessions first."))?;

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
    project.delete().await?;
    hub.changed("projects", project_id);

    Ok(Redirect::to("/projects"))
}
