use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use serde_json::json;

use crate::factory::project_config::{self, ProjectConfig};
use crate::factory::{maps, tracker};
use crate::models::decision::state as decision_state;
use crate::models::{Decision, Draft, Effort, Map, MapPolicy, Profile, Project, Session, User};
use crate::sessions::SessionHub;

#[laravel::input]
#[validate(anyone)]
pub struct NewMap {
    #[validate(required, max_length(120))]
    title: String,
    #[validate(required)]
    idea: String,
}

/// Starts a Map in the Project and opens its Charting Session.
pub async fn store(
    Authenticated(user): Authenticated<User>,
    project: Project,
    Valid(input): Valid<NewMap>,
) -> laravel::Result<Redirect> {
    match maps::start(&user, &project, input.title.trim(), input.idea.trim()).await {
        Ok(map) => Ok(Redirect::to(format!("/maps/{}", map.id))),
        Err(error) => {
            inertia::flash("error", format!("Loom couldn't start the Map: {error}"))?;

            Ok(Redirect::back())
        }
    }
}

pub async fn show(
    Authenticated(user): Authenticated<User>,
    map: Map,
    hub: Inject<SessionHub>,
) -> laravel::Result<Page> {
    user.authorize(MapPolicy::drive, &map).await?;
    let project = Project::find_or_fail(map.project_id).await?;
    let config = project_config::load(&project).await;
    let drafts = Draft::query()
        .filter(Draft::map_id.eq(map.id))
        .order_by(Draft::id.desc())
        .get()
        .await?;

    Ok(inertia::render(
        "Maps/Show",
        props! {
            map => json!({
                "id": map.id,
                "title": map.title,
                "idea": map.idea,
                "branch": map.branch,
                "state": map.state,
                "busy": map.busy,
                "error": map.error,
                "fast_forward_failed": map.fast_forward_failed,
                "ended_at": map.ended_at,
                "destination": map.destination,
                "notes": map.notes,
                "fog": map.fog,
                "out_of_scope": map.out_of_scope,
                "pr_number": map.pr_number,
                "pr_url": map.pr_url,
                "issue_number": map.issue_number,
                "issue_url": tracker::issue_url(&config, map.issue_number),
            }),
            project => json!({
                "id": project.id,
                "name": project.name,
                "folder": project.is_folder(),
                "tracker": config.tracker,
                "base_branch": config.base_branch,
            }),
            claude => hub.info(Profile::current_id(map.user_id).await?),
            decisions => charted(&maps::decisions_of(map.id).await?, &config),
            drafts,
            efforts => handed_off(&map).await?,
            sessions => sessions_of(&map).await?,
        },
    ))
}

/// The Map's Decisions at low resolution: those resolved so far, the frontier that can be taken
/// now, those still blocked, and those ruled out. Each names its blockers by title.
fn charted(decisions: &[Decision], config: &ProjectConfig) -> serde_json::Value {
    let shown = |decision: &Decision| {
        let blockers = decision.blockers();
        let names = |of: Vec<&Decision>| of.iter().map(|blocker| blocker.title.clone()).collect::<Vec<_>>();

        json!({
            "id": decision.id,
            "title": decision.title,
            "question": decision.question,
            "kind": decision.kind,
            "hitl": decision.hitl,
            "state": decision.state,
            "answer": decision.answer,
            "gist": decision.gist,
            "prototype_branch": decision.prototype_branch,
            "reason": decision.reason,
            "issue_number": decision.issue_number,
            "issue_url": tracker::issue_url(config, decision.issue_number),
            "blocked_by": names(decisions.iter().filter(|blocker| blockers.contains(&blocker.position)).collect()),
            "waits_on": names(decision.waits_on(decisions)),
        })
    };
    let group = |belongs: &dyn Fn(&Decision) -> bool| {
        decisions
            .iter()
            .filter(|decision| belongs(decision))
            .map(shown)
            .collect::<Vec<_>>()
    };

    json!({
        "so_far": group(&|decision| decision.state == decision_state::RESOLVED),
        "frontier": group(&|decision| decision.is_on_frontier(decisions)),
        "blocked": group(&|decision| !decision.is_settled() && !decision.is_on_frontier(decisions)),
        "ruled_out": group(&|decision| decision.is_ruled_out()),
    })
}

/// The Efforts the Map handed off, in the order it proposed them.
async fn handed_off(map: &Map) -> laravel::Result<Vec<serde_json::Value>> {
    Ok(Effort::query()
        .filter(Effort::map_id.eq(map.id))
        .order_by(Effort::id.asc())
        .get()
        .await?
        .into_iter()
        .map(|effort| {
            json!({
                "id": effort.id,
                "title": effort.title,
                "route": effort.route,
                "stage": effort.stage,
                "blocked": effort.blocked,
                "ended": effort.ended_at.is_some(),
            })
        })
        .collect())
}

/// The Map's Sessions, each with what its side panel shows.
async fn sessions_of(map: &Map) -> laravel::Result<Vec<serde_json::Value>> {
    let sessions = Session::query()
        .filter(Session::map_id.eq(map.id))
        .order_by(Session::id.asc())
        .get()
        .await?;
    let mut shown = Vec::with_capacity(sessions.len());

    for session in sessions {
        let mut session_shown = serde_json::to_value(&session)?;
        session_shown["details"] = session.details(None).await?;
        session_shown["changes"] = session.changed_files().await?;
        shown.push(session_shown);
    }

    Ok(shown)
}

/// Ends the Map and cleans up after it.
pub async fn destroy(Authenticated(user): Authenticated<User>, map: Map) -> laravel::Result<Redirect> {
    user.authorize(MapPolicy::drive, &map).await?;
    if map.busy.is_some() {
        return super::back(Err(laravel::Error::msg("Loom is still busy with this Map.")));
    }

    super::back(maps::end(map.id).await)
}
