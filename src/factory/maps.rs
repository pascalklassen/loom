//! Maps: work too big and foggy for one Effort. A Map lives on its own branch and Worktree, cut
//! from the Base branch with the Effort module's helpers, where its Sessions chart it.

use std::future::Future;

use laravel::container::Inject;
use laravel::model::{create, update};
use serde_json::json;

use super::efforts::{self, cut_from_base, slugify, worktree_path};
use super::git;
use super::project_config::{self, ProjectConfig};
use crate::models::decision::state as decision_state;
use crate::models::draft::status as draft_status;
use crate::models::map::state;
use crate::models::session::{kind, state as session_state};
use crate::models::{Account, Decision, Draft, Map, Project, Session};
use crate::sessions::{NewSession, SessionHub};

async fn hub() -> laravel::Result<Inject<SessionHub>> {
    laravel::resolve::<SessionHub>().await
}

/// Starts a Map in the Project: forks its branch and Worktree from the Base branch, as an Effort's
/// are, and opens its Charting Session with the title and the idea.
pub async fn start(project: &Project, title: &str, idea: &str) -> laravel::Result<Map> {
    if let Some(reason) = project.efforts_refused() {
        return Err(laravel::Error::msg(reason));
    }

    let config = project_config::load(project).await;
    let slug = format!("{}-{}", slugify(title), laravel::str::random(4).to_lowercase());
    let branch = format!("loom/map-{slug}");
    let worktree = worktree_path(project, &format!("map-{slug}"))?;

    cut_from_base(project, &config, &branch, &worktree).await?;

    let map = create!(Map {
        project_id: project.id,
        title: title,
        idea: idea,
        slug: slug,
        branch: branch,
        worktree_path: &worktree,
        state: state::CHARTING,
        fog: (json!([])),
        out_of_scope: (json!([])),
    })
    .await?;

    let hub = hub().await?;
    hub.changed("maps", map.id);
    hub.changed("projects", project.id);

    let session = open_session(&map, &config, kind::CHART, "chart", format!("Chart: {title}")).await?;
    let prompt = format!("/{} chart {title}\n\n{idea}", config.stage("chart").skill);

    hub.send(session.id, prompt.trim()).await?;

    Ok(map)
}

/// Applies the user's decision on the Map's Draft: an approved one charts the Map and moves it on
/// to Wayfinding, and a rejected one goes back to the Charting Session with the user's comment.
pub async fn decide_draft(mut draft: Draft, approve: bool, feedback: Option<String>) -> laravel::Result<()> {
    let map_id = draft
        .map_id
        .ok_or_else(|| laravel::Error::msg("this Draft belongs to no Map"))?;
    let mut map = Map::find_or_fail(map_id).await?;

    if map.is_over() || map.state != state::CHARTING {
        laravel::abort!(409, "This Map is no longer being charted.");
    }

    if !efforts::settle_draft(&mut draft, "Map", approve, feedback).await? {
        return Ok(());
    }

    let charted = &draft.payload;

    update!(map {
        state: state::WAYFINDING,
        destination: charted["destination"].as_str().map(str::to_owned),
        notes: charted["notes"].as_str().map(str::to_owned),
        fog: charted["fog"].clone(),
        out_of_scope: charted["out_of_scope"].clone(),
    })
    .await?;

    let decisions = charted["decisions"].as_array().cloned().unwrap_or_default();

    for (index, decision) in decisions.iter().enumerate() {
        create!(Decision {
            map_id: map.id,
            position: index as i64 + 1,
            title: decision["title"].as_str().unwrap_or_default(),
            question: decision["question"].as_str().unwrap_or_default(),
            kind: decision["kind"].as_str().unwrap_or_default(),
            hitl: decision["hitl"].as_bool().unwrap_or(true),
            blocked_by: (decision["blocked_by"].clone()),
            state: decision_state::OPEN,
        })
        .await?;
    }

    hub().await?.changed("maps", map.id);

    Ok(())
}

/// The Map's Decisions, in the order they were charted.
pub async fn decisions_of(map_id: i64) -> laravel::Result<Vec<Decision>> {
    Decision::query()
        .filter(Decision::map_id.eq(map_id))
        .order_by(Decision::position.asc())
        .get()
        .await
}

/// Ends a Map and cleans up after it: its Sessions end, and its Worktree and branch go. What it
/// recorded stays readable.
pub async fn end(map_id: i64) -> laravel::Result<()> {
    let map = Map::find_or_fail(map_id).await?;

    if map.is_over() {
        laravel::abort!(409, "This Map is already over.");
    }

    let project = Project::find_or_fail(map.project_id).await?;

    step(map_id, "Ending the Map", async move {
        update!(Map::query().filter(Map::id.eq(map.id)) { ended_at: laravel::now() }).await?;
        let hub = hub().await?;

        for session in Session::query().filter(Session::map_id.eq(map.id)).get().await? {
            if session.state != session_state::ENDED {
                hub.notice(session.id, "Loom ended this Session because its Map was ended.", "info")
                    .await?;
                hub.end(session.id).await?;
            }
        }

        update!(Draft::query().filter(Draft::map_id.eq(map.id) & Draft::status.eq(draft_status::PENDING)) {
            status: draft_status::SUPERSEDED,
        })
        .await?;

        git::remove_worktree(project.repository(), &map.worktree_path, &map.branch).await;

        Ok(())
    })
    .await
}

/// Runs one of Loom's own steps on a Map in the background, showing it as the Map's `busy` line
/// while it runs and as its `error` if it fails. The Map is busy from the moment this returns.
async fn step(
    map_id: i64,
    label: &'static str,
    work: impl Future<Output = laravel::Result<()>> + Send + 'static,
) -> laravel::Result<()> {
    update!(Map::query().filter(Map::id.eq(map_id)) { busy: label, error: None::<String> }).await?;
    let hub = hub().await?;
    hub.changed("maps", map_id);

    laravel::task::background(async move {
        let outcome = work.await;
        let error = outcome.as_ref().err().map(|error| format!("{label} failed: {error}"));

        update!(Map::query().filter(Map::id.eq(map_id)) { busy: None::<String>, error: error }).await?;
        hub.changed("maps", map_id);

        outcome
    })
}

async fn open_session(
    map: &Map,
    config: &ProjectConfig,
    session_kind: &'static str,
    stage_name: &str,
    title: String,
) -> laravel::Result<Session> {
    let setup = config.stage(stage_name);
    let hub = hub().await?;
    let account_id = Account::current_id().await?;
    let reasoning_level = setup
        .reasoning_level
        .or_else(|| hub.default_reasoning_level(account_id, setup.model.as_deref()));

    hub.create(NewSession {
        project_id: Some(map.project_id),
        effort_id: None,
        ticket_id: None,
        map_id: Some(map.id),
        kind: session_kind,
        title,
        cwd: map.worktree_path.clone(),
        permission_mode: setup.permission_mode,
        model: setup.model,
        reasoning_level,
    })
    .await
}
