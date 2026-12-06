//! Maps: work too big and foggy for one Effort. A Map lives on its own branch and Worktree, cut
//! from the Base branch with the Effort module's helpers, where its Sessions chart it. Each of its
//! Decisions is resolved on a branch and Worktree of its own, cut from the Map's, which joins the
//! Map's branch again once the Decision is resolved, unless it is a Prototype: that one's code moves
//! to a local branch of its own and never merges (ADR 0009). Once nothing is left to decide, the
//! Map hands off: its hand-off Session proposes the Efforts that build its Destination.

use std::future::Future;
use std::sync::Mutex;

use laravel::container::{Inject, singleton};
use laravel::model::{create, update};
use serde_json::json;
use tokio::sync::OwnedMutexGuard;

use super::efforts::{
    self, HandedOff, InFolder, Landing, Locks, acquire, cut, cut_from_base, place, slugify, worktree_lock,
};
use super::github::Identity;
use super::project_config::{self, MergeVia, ProjectConfig, StageSetup};
use super::{gates, git, releases, tracker};
use crate::models::decision::{kind as decision_kind, state as decision_state};
use crate::models::draft::{kind as draft_kind, status as draft_status};
use crate::models::effort::route;
use crate::models::map::state;
use crate::models::session::{kind, state as session_state};
use crate::models::{Decision, Draft, Map, Project, Session, User};
use crate::sessions::{NewSession, SessionHub};

async fn hub() -> laravel::Result<Inject<SessionHub>> {
    laravel::resolve::<SessionHub>().await
}

/// One lock per Map, held while its Decisions start or join its branch, and another for its
/// GitHub issues, so each change reaches them whole and in turn.
pub struct MapLocks {
    maps: Locks<i64>,
    issues: Locks<i64>,
}

#[singleton]
async fn map_locks() -> laravel::Result<MapLocks> {
    Ok(MapLocks {
        maps: Mutex::default(),
        issues: Mutex::default(),
    })
}

async fn map_lock(map_id: i64) -> laravel::Result<OwnedMutexGuard<()>> {
    let locks = laravel::resolve::<MapLocks>().await?;

    acquire(&locks.maps, map_id).await
}

/// Held while Loom brings a Map's GitHub issues up to date.
pub(super) async fn issues_lock(map_id: i64) -> laravel::Result<OwnedMutexGuard<()>> {
    let locks = laravel::resolve::<MapLocks>().await?;

    acquire(&locks.issues, map_id).await
}

/// Starts a Map in the Project: forks its branch and Worktree from the Base branch, as an Effort's
/// are, and opens its Charting Session with the title and the idea.
pub async fn start(user: &User, project: &Project, title: &str, idea: &str) -> laravel::Result<Map> {
    if let Some(reason) = project.efforts_refused() {
        return Err(laravel::Error::msg(reason));
    }

    let config = project_config::load(project).await;
    let place = place(project, title, "map-")?;

    cut_from_base(project, &config, &Identity::of(user), &place.branch, &place.worktree).await?;

    let map = create!(Map {
        user_id: user.id,
        project_id: project.id,
        title: title,
        idea: idea,
        slug: place.slug,
        branch: place.branch,
        worktree_path: place.worktree,
        state: state::CHARTING,
        fog: (json!([])),
        out_of_scope: (json!([])),
    })
    .await?;

    let hub = hub().await?;
    hub.changed("maps", map.id, map.user_id);
    hub.changed("projects", project.id, None);

    let session = open_session(
        &map,
        config.stage("chart"),
        kind::CHART,
        format!("Chart: {title}"),
        &map.worktree_path,
        None,
    )
    .await?;
    let prompt = format!("/{} chart {title}\n\n{idea}", config.stage("chart").skill);

    hub.send(session.id, prompt.trim()).await?;

    Ok(map)
}

/// Applies the user's decision on one of the Map's Drafts: an approved Map Draft charts the Map and
/// moves it on to Wayfinding, and a rejected Draft goes back to its Session with the user's comment.
pub async fn decide_draft(mut draft: Draft, approve: bool, feedback: Option<String>) -> laravel::Result<()> {
    let map_id = draft
        .map_id
        .ok_or_else(|| laravel::Error::msg("this Draft belongs to no Map"))?;
    let mut map = Map::find_or_fail(map_id).await?;

    if draft.kind == draft_kind::EFFORTS {
        if map.is_over() || map.state != state::HANDING_OFF {
            laravel::abort!(409, "This Map is no longer handing off.");
        }

        if map.busy.is_some() {
            laravel::abort!(409, "Loom is still merging the Map's documents.");
        }

        if approve {
            return hand_over(map, draft).await;
        }

        efforts::settle_draft(&mut draft, "Efforts", approve, feedback).await?;

        return Ok(());
    }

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

    // Published before any Decision is cut from the Map's branch, so each starts with the files.
    tracker::map_changed(map.id, &format!("docs: publish the Map of {}", map.title)).await;
    hub().await?.changed("maps", map.id, map.user_id);

    schedule(map.id).await
}

/// The user approved the Efforts Draft. The Map's documents merge into the Base branch by the
/// Project's usual Merge path, its Merge Gates first, and only once they have landed does Loom
/// create the Efforts, so each forks from a Base that has them. Whatever stops the merge leaves the
/// Draft pending and creates none.
async fn hand_over(map: Map, draft: Draft) -> laravel::Result<()> {
    if draft.status != draft_status::PENDING {
        laravel::abort!(409, "This Draft has already been decided.");
    }

    let project = Project::find_or_fail(map.project_id).await?;
    let config = project_config::load(&project).await;

    if config.merge_via == MergeVia::Local
        && let Some(blocker) = efforts::checkout_blocker(&map.branch, &project, &config).await?
    {
        laravel::abort!(409, "{blocker}");
    }

    if let Some(release) = releases::open_release(project.id).await? {
        laravel::abort!(
            409,
            "Release {} of this Project is under way. Approve the Efforts once it is published or ended.",
            release.version
        );
    }

    let map_id = map.id;

    step(map_id, "Merging the Map's documents", async move {
        let _guard = map_lock(map_id).await?;
        let map = Map::find_or_fail(map_id).await?;
        let mut draft = Draft::find_or_fail(draft.id).await?;

        if map.is_over() || draft.status != draft_status::PENDING {
            return Ok(());
        }

        tracker::map_landing(&map, &format!("docs: the Map of {} is done", map.title)).await;

        // Boxed, so the step stays small enough for a debug build's stack.
        if let Err(error) = Box::pin(land_documents(&map, &project, &config)).await {
            tracker::map_changed(map.id, &format!("docs: the Map of {} still hands off", map.title)).await;

            return Err(error);
        }

        efforts::settle_draft(&mut draft, "Efforts", true, None).await?;
        create_efforts(&map, &project, &config, &draft.payload).await?;

        done(map, &project).await
    })
    .await
}

/// Lands the Map's branch in the Base branch once its Merge Gates pass: by pull request, by a
/// local Merge, or into a Folder Project's folder.
async fn land_documents(map: &Map, project: &Project, config: &ProjectConfig) -> laravel::Result<()> {
    let mut landing = Landing {
        user_id: map.user_id,
        branch: &map.branch,
        worktree: &map.worktree_path,
        checked: gates::Checked::Map(map.id),
        bump: None,
        pr_number: map.pr_number,
        message: format!("docs: the Map of {}", map.title),
    };
    let runs = efforts::run_merge_gates_on(&landing, config).await?;

    if !gates::all_passed(&runs, &config.gates_for("merge")) {
        return Err(laravel::Error::msg(format!(
            "The Merge Gates didn't pass on the Map's branch, so its documents didn't merge and no Effort was \
             created.\n\n{}",
            gates::failure_report(&runs)
        )));
    }

    if project.is_folder() {
        return match efforts::land_in_folder(project, config, &landing, async { Ok(()) }).await? {
            InFolder::Landed => Ok(()),
            InFolder::Conflicted => {
                resolve_folder_conflict(map, config).await?;

                Err(laravel::Error::msg(
                    "The folder's changes since the Map started conflict with the Map's documents, so Loom left the \
                     folder untouched and asked the hand-off Session to resolve the conflict on the Map's branch. \
                     Approve the Efforts again once it is done.",
                ))
            }
        };
    }

    let identity = Identity::of_user(map.user_id).await?;

    if config.merge_via == MergeVia::PullRequest && landing.pr_number.is_none() {
        let body = format!(
            "The documents of the Map \"{}\": the glossary, ADRs, research notes and Tracker files its Decisions \
             wrote, which the Efforts it hands off fork from.\n\n## Destination\n\n{}",
            map.title,
            map.destination.as_deref().unwrap_or(&map.idea)
        );
        let (number, url) = efforts::open_pull_request(&landing, &identity, config, &landing.message, &body).await?;

        update!(Map::query().filter(Map::id.eq(map.id)) { pr_number: number, pr_url: url }).await?;
        landing.pr_number = Some(number);
    }

    efforts::land(&landing, &identity, project, config).await
}

/// Asks the hand-off Session, in the Map's Worktree, to merge the folder's latest Snapshot into
/// the Map's branch and resolve the conflicts.
async fn resolve_folder_conflict(map: &Map, config: &ProjectConfig) -> laravel::Result<()> {
    let Some(session) = Session::first_where(Session::map_id.eq(map.id) & Session::kind.eq(kind::HAND_OFF)).await?
    else {
        return Ok(());
    };
    let base = &config.base_branch;
    let message = format!(
        "The folder of this Map's Project changed while the Map ran, and those changes conflict with the Map's \
         documents. Loom took a Snapshot of the folder onto `{base}`. Run `git merge {base}` in this Worktree, \
         resolve the conflicts so that both sides survive, commit the merge, then tell the user to approve the \
         Efforts again. Submit nothing."
    );

    hub().await?.send(session.id, &message).await
}

/// Creates the Efforts the approved Draft proposes, in order, each linked to its Map and the
/// Decisions it rests on, and to the Efforts blocking it, which come earlier in the list.
async fn create_efforts(
    map: &Map,
    project: &Project,
    config: &ProjectConfig,
    payload: &serde_json::Value,
) -> laravel::Result<()> {
    let decisions = decisions_of(map.id).await?;
    let mut created: Vec<i64> = Vec::new();

    for proposed in payload["efforts"].as_array().into_iter().flatten() {
        let decision_ids = proposed["decisions"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|title| {
                decisions
                    .iter()
                    .find(|decision| title.as_str() == Some(&decision.title))
            })
            .map(|decision| decision.id)
            .collect();
        let blocked_by = proposed["blocked_by"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|position| created.get(usize::try_from(position.as_i64()? - 1).ok()?).copied())
            .collect();

        let effort = efforts::hand_off(
            project,
            config,
            HandedOff {
                title: proposed["title"].as_str().unwrap_or_default(),
                idea: proposed["idea"].as_str().unwrap_or_default(),
                route: proposed["route"].as_str().unwrap_or(route::QUICK),
                map_id: map.id,
                user_id: map.user_id,
                decision_ids,
                blocked_by,
            },
        )
        .await?;

        created.push(effort.id);
    }

    Ok(())
}

/// The Map handed off: it is Done, its Sessions end, its Prototype branches, Worktree and branch
/// go, and its issues close. The Efforts it handed off carry on without it.
async fn done(mut map: Map, project: &Project) -> laravel::Result<()> {
    update!(map { state: state::DONE }).await?;

    wind_down(&map, project, "Loom handed the Map off, so it is done.").await?;

    let hub = hub().await?;
    hub.changed("maps", map.id, map.user_id);
    hub.changed("projects", map.project_id, None);

    Ok(())
}

/// Clears away a Map that is over, Done or Ended: its Sessions end with `notice`, its Worktrees
/// and branches go, its Decisions' and its Prototype branches included, and its issues close.
async fn wind_down(map: &Map, project: &Project, notice: &str) -> laravel::Result<()> {
    let hub = hub().await?;

    for session in Session::query().filter(Session::map_id.eq(map.id)).get().await? {
        if session.state != session_state::ENDED {
            hub.notice(session.id, notice, "info").await?;
            hub.end(session.id).await?;
        }
    }

    for decision in decisions_of(map.id).await? {
        if let (Some(worktree), Some(branch)) = (&decision.worktree_path, &decision.branch) {
            git::remove_worktree(project.repository(), worktree, branch).await;
        }

        if let Some(prototype_branch) = &decision.prototype_branch {
            let _ = git::run(project.repository(), &["branch", "-D", prototype_branch]).await;
        }
    }

    git::remove_worktree(project.repository(), &map.worktree_path, &map.branch).await;
    tracker::map_over(map.id).await;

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

/// Starts a HITL Decision the user took off the frontier.
pub async fn start_decision(decision_id: i64) -> laravel::Result<()> {
    let decision = Decision::find_or_fail(decision_id).await?;
    let map = Map::find_or_fail(decision.map_id).await?;

    if map.is_over() || map.state != state::WAYFINDING {
        laravel::abort!(409, "This Map isn't finding its way, so its Decisions don't start.");
    }

    if !decision.hitl {
        laravel::abort!(409, "Loom starts AFK Decisions by itself.");
    }

    let _guard = map_lock(map.id).await?;
    let decisions = decisions_of(map.id).await?;
    let Some(decision) = decisions.iter().find(|decision| decision.id == decision_id) else {
        return Err(laravel::Error::msg("the Decision is gone"));
    };

    if decision.state != decision_state::OPEN || !decision.is_on_frontier(&decisions) {
        laravel::abort!(
            409,
            "\"{}\" isn't on the frontier, so it can't start yet.",
            decision.title
        );
    }

    let project = Project::find_or_fail(map.project_id).await?;
    let config = project_config::load(&project).await;

    begin(&map, &project, &config, decision, &decisions).await
}

/// Starts every AFK Decision on the Map's frontier, up to the Project's parallel limit, unless
/// the Usage limit or a waiting Update holds work back. HITL Decisions wait for the user.
pub async fn schedule(map_id: i64) -> laravel::Result<()> {
    let _guard = map_lock(map_id).await?;

    schedule_locked(map_id).await
}

async fn schedule_locked(map_id: i64) -> laravel::Result<()> {
    let map = Map::find_or_fail(map_id).await?;

    if map.is_over() || map.state != state::WAYFINDING {
        return Ok(());
    }

    let project = Project::find_or_fail(map.project_id).await?;
    let config = project_config::load(&project).await;
    let decisions = decisions_of(map_id).await?;

    if way_is_clear(&map, &decisions) {
        return hand_off(map, &config, &decisions).await;
    }

    if efforts::work_is_held(map.user_id).await? {
        return Ok(());
    }

    // HITL Decisions are the user's to start, so only AFK ones count against the limit.
    let in_flight = decisions
        .iter()
        .filter(|decision| !decision.hitl && decision.state == decision_state::RUNNING)
        .count();
    let room = (config.parallel_tickets as usize).saturating_sub(in_flight);
    let ready = decisions
        .iter()
        .filter(|decision| {
            !decision.hitl && decision.state == decision_state::OPEN && decision.is_on_frontier(&decisions)
        })
        .take(room);

    for decision in ready {
        // It stays open, so the next run of the scheduler tries it again.
        if let Err(error) = begin(&map, &project, &config, decision, &decisions).await {
            let message = format!("\"{}\" couldn't start: {error}", decision.title);

            update!(Map::query().filter(Map::id.eq(map.id)) { error: message }).await?;
            laravel::report(error);
        }
    }

    hub().await?.changed("maps", map_id, map.user_id);

    Ok(())
}

/// Nothing on the Map is open or running, and no fog is left: there is nothing more to decide.
fn way_is_clear(map: &Map, decisions: &[Decision]) -> bool {
    decisions.iter().all(Decision::is_settled) && map.fog.as_array().is_none_or(Vec::is_empty)
}

/// Moves the Map on to Handing off and opens its hand-off Session, which cuts the Map into Efforts
/// from the Map and every resolved Decision's answer. The caller holds the Map's lock.
async fn hand_off(mut map: Map, config: &ProjectConfig, decisions: &[Decision]) -> laravel::Result<()> {
    let setup = config.stage("hand_off");
    let skill = setup.skill.clone();
    // Opened first, so a Session that fails to open leaves the Map to try again on the next run.
    let session = open_session(
        &map,
        setup,
        kind::HAND_OFF,
        format!("Hand off: {}", map.title),
        &map.worktree_path,
        None,
    )
    .await?;

    update!(map {
        state: state::HANDING_OFF
    })
    .await?;
    tracker::map_changed(map.id, &format!("docs: the Map of {} hands off", map.title)).await;

    let hub = hub().await?;
    hub.changed("maps", map.id, map.user_id);
    hub.changed("projects", map.project_id, None);

    let resolved: Vec<String> = decisions
        .iter()
        .filter(|decision| decision.state == decision_state::RESOLVED)
        .map(resolved_text)
        .collect();
    let prompt = format!(
        "/{skill} {title}\n\n\
         Every Decision on this Map is settled and nothing is left in the fog: the way to its Destination is \
         clear. Collapse the resolved Decisions into the Efforts that build it.\n\n\
         {view}\n\n\
         ## The resolved Decisions\n\n\
         {resolved}",
        title = map.title,
        view = map_view(&map, decisions),
        resolved = resolved.join("\n\n"),
    );

    hub.send(session.id, &prompt).await
}

/// A resolved Decision in full, by its name: its kind, with the research note it wrote or the
/// Prototype branch its code moved to, its question and its answer.
fn resolved_text(decision: &Decision) -> String {
    let wrote = match (&decision.note_path, &decision.prototype_branch) {
        (Some(note), _) => format!(", its note at `{note}`"),
        (None, Some(branch)) => format!(", its code on the local Prototype branch `{branch}`"),
        (None, None) => String::new(),
    };

    format!(
        "### {title}\n\n\
         Kind: {kind}{wrote}\n\n\
         {question}\n\n\
         **Answer**\n\n\
         {answer}",
        title = decision.title,
        kind = decision.kind,
        question = decision.question,
        answer = decision.answer.as_deref().unwrap_or_default(),
    )
}

/// What a handed-off Effort's first prompt carries from its Map: each Decision it rests on, by
/// name, in full, so its first Stage starts from what the Map settled instead of re-asking it.
pub(super) async fn briefing(map_id: i64, decision_ids: &[i64]) -> laravel::Result<String> {
    let map = Map::find_or_fail(map_id).await?;
    let rests_on: Vec<String> = decisions_of(map_id)
        .await?
        .iter()
        .filter(|decision| decision_ids.contains(&decision.id))
        .map(resolved_text)
        .collect();
    let handed_off = format!(
        "The Map \"{}\" handed this Effort off, and its documents (glossary, ADRs, research notes) are on the Base \
         branch.",
        map.title
    );

    if rests_on.is_empty() {
        return Ok(handed_off);
    }

    Ok(format!(
        "## The Map's Decisions this Effort rests on\n\n\
         {handed_off} Start from these Decisions: don't re-ask what they settled. A Prototype's branch is deleted \
         once the Map is done, so its verdict lives in its answer.\n\n\
         {rests_on}",
        rests_on = rests_on.join("\n\n"),
    ))
}

/// Starts the AFK Decisions that waited for the Usage limit to reset or an Update to install.
pub async fn start_held_decisions() -> laravel::Result<()> {
    let wayfinding = Map::query()
        .filter(Map::state.eq(state::WAYFINDING) & Map::ended_at.is_null())
        .get()
        .await?;

    for map in wayfinding {
        schedule(map.id).await?;
    }

    Ok(())
}

/// Cuts the Decision's branch and Worktree from the Map's branch and opens its Decision Session
/// with the Map and the Decision's question. The caller holds the Map's lock.
async fn begin(
    map: &Map,
    project: &Project,
    config: &ProjectConfig,
    decision: &Decision,
    decisions: &[Decision],
) -> laravel::Result<()> {
    let branch = format!("{}-d{}", map.branch, decision.position);
    let worktree = format!("{}-d{}", map.worktree_path, decision.position);

    git::remove_worktree(project.repository(), &worktree, &branch).await;
    cut(project, config, &branch, &worktree, &map.branch).await?;

    let setup = config.decision_stage(decision.hitl);
    let skill = setup.skill.clone();
    let session = open_session(
        map,
        setup,
        kind::DECISION,
        format!("Decision: {}", decision.title),
        &worktree,
        Some(decision.id),
    )
    .await?;

    update!(Decision::query().filter(Decision::id.eq(decision.id)) {
        state: decision_state::RUNNING,
        branch: &branch,
        worktree_path: &worktree,
        session_id: session.id,
    })
    .await?;

    let hub = hub().await?;
    hub.changed("maps", map.id, map.user_id);

    let reopened = decision
        .answer
        .as_deref()
        .map(|answer| {
            format!("The user reopened this Decision to revisit it. It was resolved before as:\n\n{answer}\n\n")
        })
        .unwrap_or_default();
    let prompt = format!(
        "/{skill} resolve {title}\n\n\
         You are in this Decision's Worktree, on branch `{branch}`, cut from the Map's branch `{map_branch}`. \
         Stay on this branch. Resolve this Decision, and only this one.\n\n\
         ## The Decision: {title}\n\n\
         Kind: {kind}, {loop_kind}\n\n\
         {question}\n\n\
         {reopened}\
         {view}",
        title = decision.title,
        map_branch = map.branch,
        kind = decision.kind,
        loop_kind = if decision.hitl { "HITL" } else { "AFK" },
        question = decision.question,
        view = map_view(map, decisions),
    );

    hub.send(session.id, &prompt).await
}

/// The Map at low resolution, as every Decision Session orients to it: the Map's own sections,
/// as the Tracker shows them, with the Decisions still open beside those settled so far.
fn map_view(map: &Map, decisions: &[Decision]) -> String {
    let open: Vec<String> = decisions
        .iter()
        .filter(|decision| !decision.is_settled())
        .map(|decision| {
            let waits_on: Vec<&str> = decision
                .waits_on(decisions)
                .iter()
                .map(|blocker| blocker.title.as_str())
                .collect();
            let waiting = if waits_on.is_empty() {
                String::new()
            } else {
                format!(", waiting on {}", waits_on.join(", "))
            };

            format!(
                "**{}** ({}{waiting}): {}",
                decision.title, decision.kind, decision.question
            )
        })
        .collect();
    let mut sections = tracker::map_sections(map, decisions, |decision| format!("**{}**", decision.title));
    let after_so_far = sections
        .iter()
        .position(|(heading, _)| *heading == "Decisions so far")
        .map_or(sections.len(), |index| index + 1);
    sections.insert(after_so_far, ("Open Decisions", tracker::bullets(&open)));

    let sections: Vec<String> = sections
        .iter()
        .map(|(heading, section)| {
            format!(
                "### {heading}

{section}"
            )
        })
        .collect();

    format!(
        "## The Map: {}

{}",
        map.title,
        sections.join(
            "

"
        )
    )
}

/// What a Decision Session's resolution carries: the answer, and how it reshapes the Map.
#[derive(Debug, Default)]
pub struct Resolution {
    pub answer: String,
    /// The answer in one line, as the Map lists it.
    pub gist: String,
    /// Decisions the resolution charts, in order.
    pub decisions: Vec<NewDecision>,
    /// Fog the resolution made specifiable, by its exact line.
    pub fog_graduated: Vec<String>,
    pub fog_added: Vec<String>,
    /// Open Decisions the resolution rules out of scope or invalidates.
    pub ruled_out: Vec<RuledOut>,
}

#[derive(Debug)]
pub struct NewDecision {
    pub title: String,
    pub question: String,
    pub kind: String,
    pub hitl: bool,
    pub blocked_by: Vec<Blocker>,
}

/// A Decision blocking a new one: one the Map already has, by its title, or one charted earlier in
/// the same resolution, by its 1-based position there.
#[derive(Debug)]
pub enum Blocker {
    Named(String),
    New(i64),
}

#[derive(Debug)]
pub struct RuledOut {
    pub title: String,
    /// The state it moves to: `decision_state::OUT_OF_SCOPE` or `decision_state::INVALIDATED`.
    pub state: &'static str,
    pub reason: String,
}

/// A Decision Session resolved its Decision. Loom takes the resolution in the background: the
/// Decision's work joins the Map's branch, or a Prototype's moves to its own local branch, and
/// only then is the resolution applied.
pub async fn decision_resolved(decision: &Decision, resolution: Resolution) -> laravel::Result<()> {
    let decision_id = decision.id;
    let map_id = decision.map_id;

    laravel::task::background(async move {
        let resolved = resolve(decision_id, &resolution).await;

        if let Err(error) = &resolved {
            let message = format!("Loom couldn't resolve the Decision: {error}");

            update!(Map::query().filter(Map::id.eq(map_id)) { error: message }).await?;
            hub()
                .await?
                .changed("maps", map_id, Map::find_or_fail(map_id).await?.user_id);
        }

        resolved
    })
}

async fn resolve(decision_id: i64, resolution: &Resolution) -> laravel::Result<()> {
    let decision = Decision::find_or_fail(decision_id).await?;
    let _guard = map_lock(decision.map_id).await?;

    let mut decision = Decision::find_or_fail(decision_id).await?;
    let map = Map::find_or_fail(decision.map_id).await?;

    if decision.state != decision_state::RUNNING || map.is_over() {
        return Ok(());
    }

    let (Some(worktree), Some(branch), Some(session_id)) = (
        decision.worktree_path.clone(),
        decision.branch.clone(),
        decision.session_id,
    ) else {
        return Err(laravel::Error::msg("the Decision has no Worktree"));
    };

    let owner = map.user_id;
    let author = git::Author::of_user(owner).await?;
    let project = Project::find_or_fail(map.project_id).await?;
    let hub = hub().await?;
    let mut note_path = None;

    let prototype = decision.kind == decision_kind::PROTOTYPE;
    let message = if prototype {
        format!("chore: prototype for {}", decision.title)
    } else {
        format!("docs: resolve {}", decision.title)
    };

    if !git::uncommitted(&worktree).await?.is_empty() {
        git::output(&worktree, &["add", "--all"]).await?;
        git::output_as(
            &author,
            &worktree,
            &[git::AS_LOOM.as_slice(), &["commit", "--quiet", "--message", &message]].concat(),
        )
        .await?;
    }

    // A Prototype never merges (ADR 0009): its code stays on a local branch of its own, which the
    // Worktree's removal leaves behind.
    let prototype_branch = if prototype {
        let prototype_branch = format!("prototype/{}-{}", map.slug, slugify(&decision.title));

        git::output(project.repository(), &["branch", "--force", &prototype_branch, &branch]).await?;

        Some(prototype_branch)
    } else {
        // Other Decisions may have joined the Map's branch since this one was cut, so it is
        // brought up to date here first, where a conflict is the Decision Session's to resolve.
        let merged = git::run_as(
            &author,
            &worktree,
            &[git::AS_LOOM.as_slice(), &["merge", "--no-edit", &map.branch]].concat(),
        )
        .await?;

        if merged.failed() {
            let _ = git::run(&worktree, &["merge", "--abort"]).await;
            let message = format!(
                "Other Decisions were merged into the Map's branch while you worked, and they conflict with yours. \
                 Run `git merge {}` in this Worktree, resolve the conflicts so both sides' work survives, commit, \
                 then call `resolve_decision` again.",
                map.branch
            );

            return hub.send(session_id, &message).await;
        }

        if decision.kind == decision_kind::RESEARCH {
            note_path = research_note(&project, &worktree, &map.branch).await?;
        }

        let _writing = worktree_lock(&map.worktree_path).await?;

        git::output_as(
            &author,
            &map.worktree_path,
            &[git::AS_LOOM.as_slice(), &["merge", "--no-edit", &branch]].concat(),
        )
        .await?;

        None
    };

    let notice = match &prototype_branch {
        Some(prototype_branch) => {
            format!("Loom moved this Prototype to the local branch `{prototype_branch}` and resolved the Decision.")
        }
        None => "Loom merged this Decision into the Map's branch and resolved it.".to_owned(),
    };

    // Reshaped first, so a Decision seen resolved has its whole resolution applied.
    reshape(map, resolution).await?;
    update!(decision {
        state: decision_state::RESOLVED,
        answer: &resolution.answer,
        gist: &resolution.gist,
        prototype_branch: prototype_branch,
        // A research Decision Reopened and resolved anew may have only edited its note.
        note_path: note_path.or_else(|| decision.note_path.clone()),
    })
    .await?;
    let ruled_out = resolution
        .ruled_out
        .iter()
        .map(|ruled_out| ruled_out.title.clone())
        .collect();
    tracker::decision_resolved(&decision, ruled_out, &format!("docs: {} is resolved", decision.title)).await;

    hub.notice(session_id, &notice, "info").await?;
    hub.end(session_id).await?;
    git::remove_worktree(project.repository(), &worktree, &branch).await;

    // A Decision whose blockers are now all settled joins the frontier, and an AFK one starts.
    hub.changed("maps", decision.map_id, owner);

    schedule_locked(decision.map_id).await
}

/// The research note a research Decision's branch added under the Project's docs folder, which
/// the `research` Skill writes as `<docs folder>/research/<slug>.md`.
async fn research_note(project: &Project, worktree: &str, map_branch: &str) -> laravel::Result<Option<String>> {
    let config = project_config::load(project).await;
    let folder = format!("{}/research/", config.docs_folder.trim_end_matches('/'));
    let added = git::output(
        worktree,
        &[
            "diff",
            "--name-only",
            "--diff-filter=A",
            &format!("{map_branch}...HEAD"),
        ],
    )
    .await?;

    Ok(added
        .lines()
        .find(|path| path.starts_with(&folder) && path.ends_with(".md"))
        .map(str::to_owned))
}

/// Applies the rest of a resolution to the Map: the Decisions it charts, with their blockers by
/// position on the Map, the fog it graduates or adds, and the open Decisions it rules out.
async fn reshape(mut map: Map, resolution: &Resolution) -> laravel::Result<()> {
    let decisions = decisions_of(map.id).await?;
    let last = decisions.iter().map(|decision| decision.position).max().unwrap_or(0);

    for (index, charted) in resolution.decisions.iter().enumerate() {
        let mut blocked_by = Vec::with_capacity(charted.blocked_by.len());

        for blocker in &charted.blocked_by {
            blocked_by.push(match blocker {
                Blocker::New(position) => last + position,
                Blocker::Named(title) => decisions
                    .iter()
                    .find(|decision| &decision.title == title)
                    .map(|decision| decision.position)
                    .ok_or_else(|| laravel::Error::msg(format!("the Map has no Decision called \"{title}\"")))?,
            });
        }

        create!(Decision {
            map_id: map.id,
            position: last + index as i64 + 1,
            title: &charted.title,
            question: &charted.question,
            kind: &charted.kind,
            hitl: charted.hitl,
            blocked_by: (json!(blocked_by)),
            state: decision_state::OPEN,
        })
        .await?;
    }

    for ruled_out in &resolution.ruled_out {
        update!(Decision::query().filter(
            Decision::map_id.eq(map.id) & Decision::title.eq(&ruled_out.title) & Decision::state.eq(decision_state::OPEN)
        ) {
            state: ruled_out.state,
            reason: &ruled_out.reason,
        })
        .await?;
    }

    if !resolution.fog_graduated.is_empty() || !resolution.fog_added.is_empty() {
        let mut fog: Vec<String> = serde_json::from_value(map.fog.clone()).unwrap_or_default();
        fog.retain(|line| !resolution.fog_graduated.contains(line));

        for line in &resolution.fog_added {
            if !fog.contains(line) {
                fog.push(line.clone());
            }
        }

        update!(map { fog: json!(fog) }).await?;
    }

    Ok(())
}

/// Reopens a resolved Decision, so the user can revisit its answer: it is open again, and its old
/// answer stays on the Map until it is resolved anew.
pub async fn reopen(decision_id: i64) -> laravel::Result<()> {
    let decision = Decision::find_or_fail(decision_id).await?;
    let map = Map::find_or_fail(decision.map_id).await?;

    if map.is_over() || map.state != state::WAYFINDING {
        laravel::abort!(409, "This Map isn't finding its way, so its Decisions don't reopen.");
    }

    let _guard = map_lock(map.id).await?;
    let mut decision = Decision::find_or_fail(decision_id).await?;

    if decision.state != decision_state::RESOLVED {
        laravel::abort!(
            409,
            "\"{}\" isn't resolved, so there is nothing to reopen.",
            decision.title
        );
    }

    update!(decision {
        state: decision_state::OPEN
    })
    .await?;
    tracker::decision_reopened(&decision, &format!("docs: {} is open again", decision.title)).await;
    hub().await?.changed("maps", map.id, map.user_id);

    // Open again, a reopened AFK Decision starts by itself like any other on the frontier.
    schedule_locked(map.id).await
}

/// Ends a Map and cleans up after it: its Sessions end, its Worktrees and branches go, its
/// Decisions' and its Prototype branches included, and its issues close. What it recorded stays
/// readable.
pub async fn end(map_id: i64) -> laravel::Result<()> {
    let map = Map::find_or_fail(map_id).await?;

    if map.is_over() {
        laravel::abort!(409, "This Map is already over.");
    }

    let project = Project::find_or_fail(map.project_id).await?;

    step(map_id, "Ending the Map", async move {
        // Ended first, so no Decision being resolved joins the Map's branch any more.
        update!(Map::query().filter(Map::id.eq(map.id)) { ended_at: laravel::now() }).await?;
        let _guard = map_lock(map.id).await?;
        // Read again: a hand-over may have opened the pull request since.
        let map = Map::find_or_fail(map.id).await?;

        update!(Draft::query().filter(Draft::map_id.eq(map.id) & Draft::status.eq(draft_status::PENDING)) {
            status: draft_status::SUPERSEDED,
        })
        .await?;

        wind_down(&map, &project, "Loom ended this Session because its Map was ended.").await?;

        let config = project_config::load(&project).await;
        let identity = Identity::of_user(map.user_id).await?;
        efforts::withdraw(&project, &identity, &config, &map.branch, map.pr_number).await;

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
    let owner = Map::find_or_fail(map_id).await?.user_id;
    update!(Map::query().filter(Map::id.eq(map_id)) { busy: label, error: None::<String> }).await?;
    let hub = hub().await?;
    hub.changed("maps", map_id, owner);

    laravel::task::background(async move {
        let outcome = work.await;
        let error = outcome.as_ref().err().map(|error| format!("{label} failed: {error}"));

        update!(Map::query().filter(Map::id.eq(map_id)) { busy: None::<String>, error: error }).await?;
        hub.changed("maps", map_id, owner);

        outcome
    })
}

async fn open_session(
    map: &Map,
    setup: StageSetup,
    session_kind: &'static str,
    title: String,
    cwd: &str,
    decision_id: Option<i64>,
) -> laravel::Result<Session> {
    efforts::create_session(NewSession {
        user_id: map.user_id,
        project_id: Some(map.project_id),
        effort_id: None,
        ticket_id: None,
        map_id: Some(map.id),
        decision_id,
        kind: session_kind,
        title,
        cwd: cwd.to_owned(),
        permission_mode: setup.permission_mode,
        model: setup.model,
        reasoning_level: setup.reasoning_level,
    })
    .await
}
