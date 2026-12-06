use std::collections::{HashMap, HashSet};
use std::future::Future;
use std::hash::Hash;
use std::sync::{Arc, Mutex};

use laravel::container::{Inject, singleton};
use laravel::model::{create, update};
use serde::Serialize;
use tokio::sync::OwnedMutexGuard;

use super::estimates;
use super::github::Identity;
use super::project_config::{self, MergeVia, ProjectConfig};
use super::versioning::Bump;
use super::{checkout, documents, gates, git, github, links, snapshots, tracker};
use crate::models::draft::{kind as draft_kind, status as draft_status};
use crate::models::effort::{route, stage};
use crate::models::session::{kind, state as session_state};
use crate::models::ticket::state as ticket_state;
use crate::models::waiting_point::status as waiting_status;
use crate::models::{Draft, Effort, GateRun, Profile, Project, Session, Ticket, TranscriptEvent, User, WaitingPoint};
use crate::sessions::{Answer, NewSession, SessionHub};
use crate::updates::Updates;

/// The move the user may make next on an Effort, and what stands in its way.
#[derive(Debug, Clone, Serialize)]
pub struct Next {
    pub stage: &'static str,
    pub label: &'static str,
    pub blocked: Option<String>,
    /// The model the Stage's new Sessions start at unless the user picks another, when moving
    /// into the Stage starts any.
    pub model: Option<StageModel>,
    /// The other way out of Grill, which switches the Effort's Route.
    pub alternative: Option<Move>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Move {
    pub stage: &'static str,
    pub label: &'static str,
}

#[derive(Debug, Clone, Serialize)]
pub struct StageModel {
    pub model: Option<String>,
    pub reasoning_level: Option<String>,
}

pub(super) type Locks<K> = Mutex<HashMap<K, Arc<tokio::sync::Mutex<()>>>>;

/// One lock per Effort: Tickets finish in parallel, but their branches join the Effort's branch
/// one at a time. And one per Worktree, held only while Loom writes there itself, so its Tracker
/// commits and a branch joining never trip over git's index.
pub struct EffortLocks {
    locks: Locks<i64>,
    worktrees: Locks<String>,
}

#[singleton]
async fn effort_locks() -> laravel::Result<EffortLocks> {
    Ok(EffortLocks {
        locks: Mutex::default(),
        worktrees: Mutex::default(),
    })
}

async fn lock(effort_id: i64) -> laravel::Result<OwnedMutexGuard<()>> {
    let locks = laravel::resolve::<EffortLocks>().await?;

    acquire(&locks.locks, effort_id).await
}

/// Held while Loom itself writes in a Worktree, an Effort's or a Map's.
pub(super) async fn worktree_lock(worktree: &str) -> laravel::Result<OwnedMutexGuard<()>> {
    let locks = laravel::resolve::<EffortLocks>().await?;

    acquire(&locks.worktrees, worktree.to_owned()).await
}

pub(super) async fn acquire<K: Eq + Hash>(locks: &Locks<K>, key: K) -> laravel::Result<OwnedMutexGuard<()>> {
    let lock = Arc::clone(locks.lock().expect("factory locks").entry(key).or_default());

    Ok(lock.lock_owned().await)
}

async fn hub() -> laravel::Result<Inject<SessionHub>> {
    laravel::resolve::<SessionHub>().await
}

/// The title of an architecture Effort started without one.
pub const ARCHITECTURE_TITLE: &str = "Improve architecture";

/// What the user starts an Effort with: its title, its idea, and the Route it travels. An
/// architecture Effort is a Full one whose idea is the direction its Architecture scan looks in.
pub struct Start<'a> {
    pub title: &'a str,
    pub idea: &'a str,
    pub route: &'a str,
    pub architecture: bool,
}

/// Starts an Effort on its Route: cuts its branch and Worktree from the Base branch and opens the
/// Route's first Stage, Grill, or Diagnose on a Bug Effort, whose idea is its bug report. A Folder
/// Project's Effort starts from a fresh Snapshot of the folder, its Worktree in Loom's home. One
/// started from an Issue of the Project's Tracker says so on the Issue, which closes when it merges.
pub async fn start(
    user: &User,
    project: &Project,
    start: Start<'_>,
    choice: Option<ModelChoice>,
    issue_number: Option<i64>,
) -> laravel::Result<Effort> {
    if let Some(reason) = project.efforts_refused() {
        return Err(laravel::Error::msg(reason));
    }

    if let Some(number) = issue_number
        && let Some(taken) = super::triage::taken_issues(project.id).await?.get(&number)
    {
        return Err(laravel::Error::msg(format!(
            "Issue #{number} is already being worked on in the Effort \"{}\".",
            taken.title
        )));
    }

    let config = project_config::load(project).await;
    let place = place(project, start.title, "")?;
    let identity = Identity::of(user);

    cut_from_base(project, &config, &identity, &place.branch, &place.worktree).await?;

    let effort = create!(Effort {
        user_id: user.id,
        project_id: project.id,
        title: start.title,
        idea: start.idea,
        slug: place.slug,
        branch: place.branch,
        worktree_path: place.worktree,
        route: start.route,
        architecture: start.architecture,
        stage: route::stages(start.route)[0],
        stage_model: choice.as_ref().map(|choice| choice.model.clone()),
        stage_reasoning_level: choice.and_then(|choice| choice.reasoning_level),
        issue_number: issue_number,
    })
    .await?;

    if let Some(number) = issue_number {
        let cwd = project.path.clone();
        let comment = format!("Loom started the Effort \"{}\" for this Issue.", effort.title);

        laravel::task::spawn(async move {
            if let Err(error) = github::comment_on_issue(&cwd, &identity, number, &comment).await {
                laravel::report(error);
            }
        });
    }

    open_first_stage(&effort, &config).await?;

    Ok(effort)
}

/// An Effort a Map hands off: what it builds, the ids of the Map's Decisions it rests on, and the
/// ids of the Efforts that must merge before it starts.
pub(super) struct HandedOff<'a> {
    pub title: &'a str,
    pub idea: &'a str,
    pub route: &'a str,
    pub map_id: i64,
    /// The Map's User, whom the Effort belongs to.
    pub user_id: i64,
    pub decision_ids: Vec<i64>,
    pub blocked_by: Vec<i64>,
}

/// Creates an Effort a Map hands off. With no blockers it starts at once, as any Effort does; with
/// blockers it is Blocked, with no branch, Worktree or Session until it starts.
pub(super) async fn hand_off(
    project: &Project,
    config: &ProjectConfig,
    handed: HandedOff<'_>,
) -> laravel::Result<Effort> {
    let place = place(project, handed.title, "")?;
    let blocked = !handed.blocked_by.is_empty();

    if !blocked {
        let identity = Identity::of_user(handed.user_id).await?;
        cut_from_base(project, config, &identity, &place.branch, &place.worktree).await?;
    }

    let effort = create!(Effort {
        user_id: handed.user_id,
        project_id: project.id,
        title: handed.title,
        idea: handed.idea,
        slug: place.slug,
        branch: place.branch,
        worktree_path: place.worktree,
        route: handed.route,
        stage: route::stages(handed.route)[0],
        map_id: handed.map_id,
        decision_ids: (Some(serde_json::json!(handed.decision_ids))),
        blocked_by: (Some(serde_json::json!(handed.blocked_by))),
        blocked: blocked,
    })
    .await?;

    if !blocked {
        open_first_stage(&effort, config).await?;
    }

    hub().await?.changed("efforts", effort.id, effort.user_id);

    Ok(effort)
}

/// The Efforts blocking this one, each with whether it is over: merged or Ended.
pub async fn blockers_of(effort: &Effort) -> laravel::Result<Vec<Effort>> {
    let blockers = effort.blockers();

    if blockers.is_empty() {
        return Ok(Vec::new());
    }

    Effort::query()
        .filter(Effort::id.is_in(blockers))
        .order_by(Effort::id.asc())
        .get()
        .await
}

/// A Blocked Effort the user may start: each Effort blocking it has merged or been Ended.
pub async fn is_startable(effort: &Effort) -> laravel::Result<bool> {
    if !effort.blocked || effort.is_over() {
        return Ok(false);
    }

    Ok(blockers_of(effort).await?.iter().all(Effort::is_over))
}

/// The lines a Blocked Effort carries for blockers that were Ended rather than merged, or Deleted,
/// so the user can decide whether it still makes sense.
pub async fn blocker_notices(effort: &Effort) -> laravel::Result<Vec<String>> {
    let blockers = blockers_of(effort).await?;
    let deleted = effort.blockers().len().saturating_sub(blockers.len());
    let mut notices: Vec<String> = blockers
        .into_iter()
        .filter(|blocker| blocker.ended_at.is_some())
        .map(|blocker| {
            format!(
                "\"{}\", which this Effort waited on, was ended without merging.",
                blocker.title
            )
        })
        .collect();

    match deleted {
        0 => {}
        1 => notices.push("An Effort this one waited on was deleted.".to_owned()),
        _ => notices.push(format!("{deleted} Efforts this one waited on were deleted.")),
    }

    Ok(notices)
}

/// Starts a Blocked Effort whose blockers have all merged or been Ended: cuts its branch and
/// Worktree from the Base branch as it is now and opens its Route's first Stage. Only ever the
/// user's move.
pub async fn start_blocked(effort_id: i64) -> laravel::Result<()> {
    let effort = Effort::find_or_fail(effort_id).await?;

    if !effort.blocked || effort.is_over() {
        laravel::abort!(409, "This Effort isn't waiting to start.");
    }

    let open: Vec<String> = blockers_of(&effort)
        .await?
        .into_iter()
        .filter(|blocker| !blocker.is_over())
        .map(|blocker| format!("\"{}\"", blocker.title))
        .collect();

    if !open.is_empty() {
        laravel::abort!(
            409,
            "This Effort can start once {} has merged or been ended.",
            open.join(", ")
        );
    }

    let project = Project::find_or_fail(effort.project_id).await?;

    if let Some(reason) = project.efforts_refused() {
        laravel::abort!(409, "{reason}");
    }

    let config = project_config::load(&project).await;

    step(effort_id, "Starting the Effort", async move {
        let _guard = lock(effort.id).await?;

        let identity = Identity::of_user(effort.user_id).await?;
        cut_from_base(&project, &config, &identity, &effort.branch, &effort.worktree_path).await?;
        update!(Effort::query().filter(Effort::id.eq(effort.id)) { blocked: false }).await?;

        open_first_stage(&Effort::find_or_fail(effort.id).await?, &config).await
    })
    .await
}

/// Tells the pages of the Blocked Efforts `over` blocks that it merged or was Ended, which may
/// leave them startable. Loom never starts them itself.
async fn unblock_dependents(over: &Effort) -> laravel::Result<()> {
    let hub = hub().await?;

    for dependent in Effort::query()
        .filter(Effort::project_id.eq(over.project_id) & Effort::blocked.eq(true) & Effort::ended_at.is_null())
        .get()
        .await?
        .into_iter()
        .filter(|dependent| dependent.blockers().contains(&over.id))
    {
        hub.changed("efforts", dependent.id, dependent.user_id);
    }

    Ok(())
}

/// Where new work in a Project lives: its slug, and the branch and Worktree it gets from it.
pub(super) struct Place {
    pub slug: String,
    pub branch: String,
    pub worktree: String,
}

/// A new place for work titled `title`, its branch and Worktree named with `prefix` before the slug.
pub(super) fn place(project: &Project, title: &str, prefix: &str) -> laravel::Result<Place> {
    let slug = format!("{}-{}", slugify(title), laravel::str::random(4).to_lowercase());

    Ok(Place {
        branch: format!("loom/{prefix}{slug}"),
        worktree: worktree_path(project, &format!("{prefix}{slug}"))?,
        slug,
    })
}

/// Opens the Session of the Effort's first Stage in its Worktree, with its idea, and with the
/// Decisions it rests on when a Map handed it off. An architecture Effort's Grill runs at the
/// `scan` Stage's setup, so its first prompt opens the Architecture scan.
async fn open_first_stage(effort: &Effort, config: &ProjectConfig) -> laravel::Result<()> {
    let first = effort.stage.as_str();
    let (session_kind, label) = if first == stage::DIAGNOSE {
        (kind::DIAGNOSE, "Diagnose")
    } else {
        (kind::GRILL, "Grill")
    };
    let setup_name = if effort.architecture { "scan" } else { first };
    let session = open_session(
        effort,
        config,
        session_kind,
        setup_name,
        format!("{label}: {}", effort.title),
        &effort.worktree_path,
        None,
    )
    .await?;
    let mut prompt = format!(
        "/{} {}\n\n{}",
        config.stage(setup_name).skill,
        effort.title,
        effort.idea.trim()
    );

    if let Some(map_id) = effort.map_id {
        prompt.push_str("\n\n");
        prompt.push_str(&super::maps::briefing(map_id, &effort.rests_on()).await?);
    }

    // Diagnose fixes the bug in the Worktree it starts in.
    if first == stage::DIAGNOSE {
        prompt.push_str(&format!(
            "\n\nYou are in the Effort's Worktree, on its branch `{}`. Stay on this branch.",
            effort.branch
        ));
    }

    hub().await?.send(session.id, prompt.trim()).await
}

/// Carries the Architecture scan's Deepening opportunity at the 1-based `position`. The Effort is
/// retitled after it, its branch keeping the name it was cut with. On a GitHub Tracker the
/// opportunities left over wait as proposed Issues. Then the Grill hears which one to grill.
pub async fn carry(waiting_point: WaitingPoint, position: usize) -> laravel::Result<()> {
    if waiting_point.status != waiting_status::PENDING {
        return Ok(());
    }

    let session = Session::find_or_fail(waiting_point.session_id).await?;
    let effort_id = session
        .effort_id
        .ok_or_else(|| laravel::Error::msg("this scan belongs to no Effort"))?;
    let opportunities = waiting_point.payload["opportunities"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    let title = opportunities
        .get(position.wrapping_sub(1))
        .and_then(|carried| carried["title"].as_str())
        .map(str::trim)
        .ok_or_else(|| laravel::Error::msg(format!("The report has no opportunity {position}.")))?;

    update!(Effort::query().filter(Effort::id.eq(effort_id)) { title: title }).await?;

    let effort = Effort::find_or_fail(effort_id).await?;
    let project = Project::find_or_fail(effort.project_id).await?;

    if super::triage::github_tracker(&project).await.is_ok() {
        let leftovers = opportunities
            .iter()
            .enumerate()
            .filter(|(index, _)| index + 1 != position)
            .map(|(_, opportunity)| opportunity);

        super::retros::leftovers_proposed(&effort, &session, &project, leftovers).await?;
    }

    let hub = hub().await?;
    hub.changed("efforts", effort.id, effort.user_id);

    hub.answer(waiting_point, Answer::Carry(position)).await
}

/// The button the Effort's page offers to move it on, if its Stage has one.
pub async fn next(effort: &Effort, config: &ProjectConfig) -> laravel::Result<Option<Next>> {
    // A Blocked Effort hasn't started its first Stage, so there is nothing to move on from.
    if effort.ended_at.is_some() || effort.blocked {
        return Ok(None);
    }

    let blocked_by_work = effort.busy.clone().map(|busy| format!("Loom is busy: {busy}."));

    // Grill has two ways out, and the Route the Effort is on decides which is the usual one.
    let (to, alternative) = if effort.stage == stage::GRILL {
        let spec = Move {
            stage: stage::SPEC,
            label: "Write the Spec",
        };
        let implement = Move {
            stage: stage::IMPLEMENT,
            label: "Implement now",
        };

        if effort.route == route::QUICK {
            (implement, Some(spec))
        } else {
            (spec, Some(implement))
        }
    } else {
        let Some(to) = route::after(&effort.route, &effort.stage) else {
            return Ok(None);
        };
        let label = match to {
            stage::TICKETS => "Break into Tickets",
            stage::IMPLEMENT => "Start implementing",
            stage::REVIEW => "Start the Review",
            stage::GATES => "Run the Gates",
            stage::MERGE => "Prepare the merge",
            // Merging is its own action, not a Stage move.
            _ => return Ok(None),
        };

        (Move { stage: to, label }, None)
    };

    let blocked = match effort.stage.as_str() {
        stage::GRILL => session_of(effort.id, kind::GRILL)
            .await?
            .is_some_and(|session| session.state == session_state::WORKING)
            .then(|| "Claude Code is still working.".to_owned()),
        stage::SPEC => effort.spec_body.is_none().then(|| "Approve the Spec first.".to_owned()),
        stage::TICKETS => {
            let approved = Ticket::query().filter(Ticket::effort_id.eq(effort.id)).count().await? > 0;

            (!approved).then(|| "Approve the Tickets first.".to_owned())
        }
        stage::IMPLEMENT if effort.route == route::QUICK => {
            unfinished(effort, kind::GRILL, "Claude Code hasn't finished the work yet.").await?
        }
        stage::DIAGNOSE => unfinished(effort, kind::DIAGNOSE, "Claude Code hasn't finished the diagnosis yet.").await?,
        stage::IMPLEMENT => {
            let open = Ticket::query()
                .filter(Ticket::effort_id.eq(effort.id) & Ticket::state.ne(ticket_state::DONE))
                .count()
                .await?;

            (open > 0).then(|| format!("{open} of the Tickets are not done yet."))
        }
        stage::REVIEW => {
            let fixing = session_of(effort.id, kind::FIX)
                .await?
                .is_some_and(|session| session.state == session_state::WORKING);

            if effort.review.is_none() {
                Some("The review isn't in yet.".to_owned())
            } else if fixing {
                Some("Claude Code is still fixing the findings.".to_owned())
            } else {
                None
            }
        }
        stage::GATES => merge_gates_blocker(&landing(effort), config).await?,
        _ => None,
    };
    // Leaving Grill starts no Session: the Grill Session writes the Spec or builds the work itself.
    let opens = match to.stage {
        _ if effort.stage == stage::GRILL => None,
        stage::TICKETS => Some("tickets"),
        stage::IMPLEMENT => Some("implement"),
        stage::REVIEW => Some("review"),
        stage::MERGE => Some("pr"),
        _ => None,
    };

    Ok(Some(Next {
        stage: to.stage,
        label: to.label,
        blocked: blocked_by_work.or(blocked),
        alternative,
        model: opens.map(|stage_name| {
            let setup = config.stage(stage_name);

            StageModel {
                model: setup.model,
                reasoning_level: setup.reasoning_level,
            }
        }),
    }))
}

/// What stops an Effort built in its own Session, without Tickets, from moving on: that Session
/// still working, or no summary from it yet.
async fn unfinished(effort: &Effort, session_kind: &str, not_finished: &str) -> laravel::Result<Option<String>> {
    let working = session_of(effort.id, session_kind)
        .await?
        .is_some_and(|session| session.state == session_state::WORKING);

    Ok(if working {
        Some("Claude Code is still working.".to_owned())
    } else if effort.summary.is_none() {
        Some(not_finished.to_owned())
    } else {
        None
    })
}

/// The model and Reasoning level the user picked for a Stage, over the Project's default.
#[derive(Debug, Clone)]
pub struct ModelChoice {
    pub model: String,
    pub reasoning_level: Option<String>,
}

/// Moves the Effort to its next Stage, or to `to` where it has two ways on, as the user asked, and
/// starts that Stage's work.
pub async fn advance(effort_id: i64, to: Option<&str>, choice: Option<ModelChoice>) -> laravel::Result<()> {
    let mut effort = Effort::find_or_fail(effort_id).await?;
    let project = Project::find_or_fail(effort.project_id).await?;
    let config = project_config::load(&project).await;

    if effort.route == route::BUG
        && let Some(to) = to.filter(|to| !route::stages(route::BUG).contains(to))
    {
        laravel::abort!(409, "A Bug Effort never changes its Route, and {to} isn't on it.");
    }

    let Some(next) = next(&effort, &config).await? else {
        laravel::abort!(409, "This Effort has no next Stage to move to.");
    };

    if let Some(blocked) = next.blocked {
        laravel::abort!(409, "{blocked}");
    }

    let moving_to = match (to, &next.alternative) {
        (None, _) => next.stage,
        (Some(to), _) if to == next.stage => next.stage,
        (Some(to), Some(alternative)) if to == alternative.stage => alternative.stage,
        (Some(to), _) => laravel::abort!(409, "This Effort can't move to {to} from here."),
    };

    // Leaving Grill sets the Route: by the Spec it is Full, by implementing at once it is Quick.
    let travelling = match (effort.stage.as_str(), moving_to) {
        (stage::GRILL, stage::SPEC) => route::FULL,
        (stage::GRILL, _) => route::QUICK,
        _ => effort.route.as_str(),
    }
    .to_owned();
    let quick = travelling == route::QUICK;

    // Tickets are cut from the Effort's branch, and join its Worktree, as committed.
    if moving_to == stage::TICKETS || (moving_to == stage::IMPLEMENT && !quick) {
        commit_leftover_documents(&effort).await?;
    }

    update!(effort {
        stage: moving_to,
        route: travelling,
        error: None::<String>,
        stage_model: choice.as_ref().map(|choice| choice.model.clone()),
        stage_reasoning_level: choice.as_ref().and_then(|choice| choice.reasoning_level.clone())
    })
    .await?;

    let hub = hub().await?;
    let base = base_ref(&project, &config).await;

    match moving_to {
        stage::SPEC => {
            if let Some(session) = session_of(effort.id, kind::GRILL).await? {
                hub.send(session.id, &format!("/{}", config.stage("spec").skill))
                    .await?;
            }
        }
        stage::TICKETS => {
            let session = open_session(
                &effort,
                &config,
                kind::TICKETS,
                "tickets",
                format!("Tickets: {}", effort.title),
                &effort.worktree_path,
                None,
            )
            .await?;
            let prompt = format!("/{}\n\n{}", config.stage("tickets").skill, spec_text(&effort));

            hub.send(session.id, &prompt).await?;
        }
        stage::IMPLEMENT if quick => {
            if let Some(session) = session_of(effort.id, kind::GRILL).await? {
                let setup = config.stage("implement");
                let prompt = format!(
                    "/{} The work is the design we agreed above in this Session: build it. There are no \
                     Tickets.\n\n\
                     You are in the Effort's Worktree, on its branch `{}`. Stay on this branch.",
                    setup.skill, effort.branch
                );

                update!(effort {
                    agreement: closing_message(session.id).await?
                })
                .await?;
                // Switched first: the Session may finish its turn as soon as it hears the work.
                hub.set_mode(session.id, &setup.permission_mode).await?;
                hub.send(session.id, &prompt).await?;
            }
        }
        stage::IMPLEMENT => schedule(effort.id).await?,
        stage::REVIEW => {
            let session = open_session(
                &effort,
                &config,
                kind::REVIEW,
                "review",
                format!("Review: {}", effort.title),
                &effort.worktree_path,
                None,
            )
            .await?;
            let prompt = format!(
                "/{} {base}\n\nReview this Effort's whole change against its Base branch: `git diff {base}...HEAD`.\n\n{}",
                config.stage("review").skill,
                brief(&effort).await?,
            );

            hub.send(session.id, &prompt).await?;
        }
        stage::GATES => run_merge_gates(effort.id).await?,
        stage::MERGE => {
            let (title, instructions) = match config.merge_via {
                MergeVia::PullRequest => (
                    format!("Pull request: {}", effort.title),
                    format!("/{}\n\nWrite the pull request", config.stage("pr").skill),
                ),
                MergeVia::Local => (
                    format!("Merge commit: {}", effort.title),
                    "Loom merges this Effort into its Base branch locally. Write the merge commit message: a \
                     one-line subject as the `title` and plain prose as the `body`, and hand them over with \
                     `mcp__loom__submit_pr_body`. Then end your turn.\n\nWrite the merge commit message"
                        .to_owned(),
                ),
            };
            let session = open_session(&effort, &config, kind::PR, "pr", title, &effort.worktree_path, None).await?;
            let prompt = format!(
                "{instructions} for this Effort's change against `{base}` (`git log {base}..HEAD`, \
                 `git diff {base}...HEAD`).\n\n{}",
                brief(&effort).await?,
            );

            hub.send(session.id, &prompt).await?;
        }
        _ => {}
    }

    hub.changed("efforts", effort.id, effort.user_id);

    Ok(())
}

/// Commits the Documents the Effort's Grill, Spec or Tickets Session wrote in its Worktree and
/// left uncommitted. Anything else uncommitted there refuses the move: that is a Session's work,
/// not Loom's to commit.
async fn commit_leftover_documents(effort: &Effort) -> laravel::Result<()> {
    let worktree = &effort.worktree_path;
    let _writing = worktree_lock(worktree).await?;
    let uncommitted = documents::uncommitted(worktree).await?;

    if !uncommitted.others.is_empty() {
        laravel::abort!(
            409,
            "The Effort's Worktree has uncommitted changes that aren't glossaries, ADRs or \
             `.out-of-scope/` records: {}. Commit or discard them first.",
            uncommitted.others.join(", ")
        );
    }

    let message = format!(
        "docs: the glossaries, ADRs and out-of-scope records of {}",
        effort.title
    );
    documents::commit(worktree, &uncommitted.documents, effort.user_id, &message).await?;

    Ok(())
}

/// Applies the user's decision on a Draft: an approved one becomes the Effort's Spec or Tickets and
/// is published, and a rejected one goes back to its Session with the user's comment.
pub async fn decide_draft(mut draft: Draft, approve: bool, feedback: Option<String>) -> laravel::Result<()> {
    let what = if draft.kind == draft_kind::SPEC {
        "Spec"
    } else {
        "Tickets"
    };

    if !settle_draft(&mut draft, what, approve, feedback).await? {
        return Ok(());
    }

    let hub = hub().await?;
    let effort_id = draft
        .effort_id
        .ok_or_else(|| laravel::Error::msg("this Draft belongs to no Effort"))?;
    let mut effort = Effort::find_or_fail(effort_id).await?;

    if draft.kind == draft_kind::SPEC {
        let title = draft.payload["title"].as_str().unwrap_or(&effort.title).to_owned();
        let body = draft.payload["body"].as_str().unwrap_or_default().to_owned();

        update!(effort {
            spec_title: &title,
            spec_body: &body,
            // A Bump the user already set wins over the one the Spec proposed.
            bump: effort
                .bump
                .clone()
                .or_else(|| draft.payload["bump"].as_str().map(str::to_owned)),
            bump_reason: effort
                .bump_reason
                .clone()
                .or_else(|| draft.payload["bump_reason"].as_str().map(str::to_owned))
        })
        .await?;

        step(effort.id, "Publishing the Spec", tracker::publish_spec(effort.id)).await?;
    } else {
        let drafted = draft.payload["tickets"].as_array().cloned().unwrap_or_default();

        for (index, ticket) in drafted.iter().enumerate() {
            create!(Ticket {
                effort_id: effort.id,
                position: index as i64 + 1,
                title: ticket["title"].as_str().unwrap_or_default(),
                what_to_build: ticket["what_to_build"].as_str().unwrap_or_default(),
                acceptance_criteria: (ticket["acceptance_criteria"].clone()),
                blocked_by: (ticket["blocked_by"].clone()),
                size: ticket["size"].as_str().map(str::to_owned),
                state: ticket_state::PENDING,
            })
            .await?;
        }

        step(effort.id, "Publishing the Tickets", tracker::publish_tickets(effort.id)).await?;
    }

    hub.changed("efforts", effort.id, effort.user_id);

    Ok(())
}

/// Marks a pending Draft as the user decided it, and says whether they approved it. One sent back
/// goes to its Session with their comment, to be reworked and submitted again.
pub(super) async fn settle_draft(
    draft: &mut Draft,
    what: &str,
    approve: bool,
    feedback: Option<String>,
) -> laravel::Result<bool> {
    if draft.status != draft_status::PENDING {
        laravel::abort!(409, "This Draft has already been decided.");
    }

    let hub = hub().await?;

    if approve {
        update!(draft {
            status: draft_status::APPROVED
        })
        .await?;
        hub.notice(draft.session_id, &format!("You approved the {what}."), "info")
            .await?;

        return Ok(true);
    }

    let feedback = feedback.unwrap_or_default();

    update!(draft {
        status: draft_status::CHANGES_REQUESTED,
        feedback: &feedback
    })
    .await?;
    hub.send(
        draft.session_id,
        &format!("Changes requested on the {what} Draft:\n\n{feedback}\n\nRevise it and submit the whole of it again."),
    )
    .await?;

    let owner = Session::find_or_fail(draft.session_id).await?.user_id;

    if let Some(effort_id) = draft.effort_id {
        hub.changed("efforts", effort_id, owner);
    }
    if let Some(map_id) = draft.map_id {
        hub.changed("maps", map_id, owner);
    }
    if let Some(triage_id) = draft.triage_id {
        hub.changed("triages", triage_id, owner);
    }

    Ok(false)
}

/// Starts every Ticket whose blockers are done, up to the Project's parallel limit.
pub async fn schedule(effort_id: i64) -> laravel::Result<()> {
    let _guard = lock(effort_id).await?;

    schedule_locked(effort_id).await
}

async fn schedule_locked(effort_id: i64) -> laravel::Result<()> {
    let effort = Effort::find_or_fail(effort_id).await?;

    if effort.stage != stage::IMPLEMENT || effort.ended_at.is_some() {
        return Ok(());
    }

    if work_is_held(effort.user_id).await? {
        return Ok(());
    }

    let project = Project::find_or_fail(effort.project_id).await?;
    let config = project_config::load(&project).await;
    let tickets = tickets_of(effort_id).await?;

    let done: HashSet<i64> = tickets
        .iter()
        .filter(|ticket| ticket.state == ticket_state::DONE)
        .map(|ticket| ticket.position)
        .collect();
    let in_flight_tickets: Vec<&Ticket> = tickets
        .iter()
        .filter(|ticket| ticket.state != ticket_state::DONE && ticket.state != ticket_state::PENDING)
        .collect();
    let mut in_flight = in_flight_tickets.len() as i64;
    // A Ticket committing straight to the Effort's branch would break another Ticket's
    // fast-forward, so it runs alone even when the Project's limit was raised meanwhile.
    let limit = if in_flight_tickets.iter().any(|ticket| ticket.in_efforts_worktree()) {
        1
    } else {
        config.parallel_tickets
    };

    for ticket in &tickets {
        if in_flight >= limit {
            break;
        }

        let ready =
            ticket.state == ticket_state::PENDING && ticket.blockers().iter().all(|blocker| done.contains(blocker));

        if ready {
            in_flight += 1;

            if let Err(error) = start_ticket(&effort, &project, &config, ticket.clone(), &tickets).await {
                let message = format!("Ticket {} couldn't start: {error}", ticket.position);

                move_ticket(ticket.id, None, ticket_state::STUCK).await?;
                update!(Effort::query().filter(Effort::id.eq(effort.id)) { error: message }).await?;
                laravel::report(error);
            }
        }
    }

    hub().await?.changed("efforts", effort_id, effort.user_id);

    Ok(())
}

/// Whether work Loom would start by itself for the User, a Ticket or an AFK Decision, has to wait
/// for now.
pub(super) async fn work_is_held(user_id: i64) -> laravel::Result<bool> {
    // Work started now would only stop at the User's Current Profile's limit, so it waits for the
    // reset, or for a switch to another Profile.
    let profile_id = Profile::current_id(user_id).await?;

    if hub().await?.usage_resets_at(profile_id).is_some() {
        return Ok(true);
    }

    // The user is waiting for Loom to go quiet so it can replace itself.
    Ok(laravel::resolve::<Updates>().await?.is_waiting())
}

/// Starts the Tickets that waited for the Usage limit to reset.
pub async fn start_held_tickets() -> laravel::Result<()> {
    let implementing = Effort::query()
        .filter(Effort::stage.eq(stage::IMPLEMENT) & Effort::ended_at.is_null())
        .get()
        .await?;

    for effort in implementing {
        schedule(effort.id).await?;
    }

    Ok(())
}

async fn start_ticket(
    effort: &Effort,
    project: &Project,
    config: &ProjectConfig,
    mut ticket: Ticket,
    tickets: &[Ticket],
) -> laravel::Result<()> {
    // One Ticket at a time needs no checkout of its own: it works on the Effort's branch, and its
    // Change is measured from where that branch stood when it started.
    let (branch, worktree, started_from) = if config.parallel_tickets == 1 {
        let head = git::head(&effort.worktree_path).await?;

        (None, effort.worktree_path.clone(), Some(head))
    } else {
        let branch = format!("{}-t{}", effort.branch, ticket.position);
        let worktree = format!("{}-t{}", effort.worktree_path, ticket.position);

        git::remove_worktree(project.repository(), &worktree, &branch).await;
        cut(project, config, &branch, &worktree, &effort.branch).await?;

        (Some(branch), worktree, None)
    };

    let title = format!("Ticket {}: {}", ticket.position, ticket.title);
    let session = open_session(
        effort,
        config,
        kind::IMPLEMENT,
        "implement",
        title,
        &worktree,
        Some(ticket.id),
    )
    .await?;

    update!(ticket {
        branch: branch.clone(),
        worktree_path: &worktree,
        started_from: started_from,
        session_id: session.id
    })
    .await?;
    move_ticket(ticket.id, None, ticket_state::RUNNING).await?;

    let blockers: Vec<String> = tickets
        .iter()
        .filter(|other| ticket.blockers().contains(&other.position))
        .map(|other| format!("- Ticket {}: {}", other.position, other.title))
        .collect();
    let blockers = if blockers.is_empty() {
        "None.".to_owned()
    } else {
        blockers.join("\n")
    };

    let whereabouts = match &branch {
        Some(branch) => format!(
            "You are in this Ticket's Worktree, on branch `{branch}`, cut from the Effort's branch `{}`.",
            effort.branch
        ),
        None => format!(
            "You are in the Effort's Worktree, on the Effort's branch `{}`, where its Tickets run one at a time.",
            effort.branch
        ),
    };
    let prompt = format!(
        "/{skill} Ticket {position} of {count}: {title}\n\n\
         {whereabouts} Stay on this branch.\n\n\
         ## What to build\n\n{what}\n\n\
         ## Acceptance criteria\n\n{criteria}\n\n\
         ## Blocked by (already merged into your branch)\n\n{blockers}\n\n\
         ## The Spec this Ticket belongs to\n\n{spec}",
        skill = config.stage("implement").skill,
        position = ticket.position,
        count = tickets.len(),
        title = ticket.title,
        what = ticket.what_to_build,
        criteria = checklist(&ticket.criteria()),
        spec = spec_text(effort),
    );

    hub().await?.send(session.id, &prompt).await
}

/// An agent says its Ticket is finished. Loom checks that claim in the background.
pub async fn ticket_finished(session: &Session, summary: &str) -> laravel::Result<()> {
    let Some(ticket_id) = session.ticket_id else {
        return Err(laravel::Error::msg("this Session works on no Ticket"));
    };

    let mut ticket = Ticket::find_or_fail(ticket_id).await?;

    if ticket.state == ticket_state::DONE || ticket.state == ticket_state::CHECKING {
        return Ok(());
    }

    update!(ticket { summary: summary }).await?;
    move_ticket(ticket_id, None, ticket_state::CHECKING).await?;
    hub().await?.changed("efforts", ticket.effort_id, session.user_id);
    let owner = session.user_id;

    laravel::task::background(async move {
        let checked = check_ticket(ticket_id).await;

        if let Err(error) = &checked {
            let message = format!("Loom couldn't finish checking the Ticket: {error}");

            move_ticket(ticket_id, None, ticket_state::STUCK).await?;
            update!(Effort::query().filter(Effort::id.eq(ticket.effort_id)) { error: message }).await?;
            hub().await?.changed("efforts", ticket.effort_id, owner);
        }

        checked
    })
}

async fn check_ticket(ticket_id: i64) -> laravel::Result<()> {
    let mut ticket = Ticket::find_or_fail(ticket_id).await?;
    let _guard = lock(ticket.effort_id).await?;

    let effort = Effort::find_or_fail(ticket.effort_id).await?;

    if effort.ended_at.is_some() {
        return Ok(());
    }

    let project = Project::find_or_fail(effort.project_id).await?;
    let config = project_config::load(&project).await;
    let hub = hub().await?;
    let author = git::Author::of_user(effort.user_id).await?;

    let (Some(worktree), Some(session_id)) = (ticket.worktree_path.clone(), ticket.session_id) else {
        return Err(laravel::Error::msg("the Ticket has no Worktree"));
    };

    let send_back = async |ticket: Ticket, message: String| -> laravel::Result<()> {
        move_ticket(ticket.id, None, ticket_state::RUNNING).await?;
        hub.send(session_id, &message).await?;
        hub.changed("efforts", ticket.effort_id, effort.user_id);

        Ok(())
    };

    let uncommitted = git::uncommitted(&worktree).await?;

    if !uncommitted.is_empty() {
        let message = format!(
            "Loom can't take the Ticket yet: the Worktree has uncommitted changes.\n\n```\n{uncommitted}\n```\n\n\
             Commit what belongs to the Ticket (or remove what doesn't), then call `finish_work` again."
        );

        return send_back(ticket, message).await;
    }

    // Other Tickets may have landed since this one was cut, so it is brought up to date before
    // its Gates run on what will actually be merged. A Ticket on the Effort's branch already is.
    let merged = match &ticket.branch {
        Some(_) => Some(git::run_as(&author, &worktree, &["merge", "--no-edit", &effort.branch]).await?),
        None => None,
    };

    if merged.is_some_and(|merged| merged.failed()) {
        let _ = git::run(&worktree, &["merge", "--abort"]).await;
        let message = format!(
            "Other Tickets were merged into the Effort's branch while you worked, and they conflict with yours. \
             Run `git merge {}` in this Worktree, resolve the conflicts, run the tests, commit, then call \
             `finish_work` again.",
            effort.branch
        );

        return send_back(ticket, message).await;
    }

    let ticket_gates = config.gates_for("ticket");
    let checked = gates::Checked::Effort {
        effort_id: effort.id,
        ticket_id: Some(ticket.id),
    };
    let runs = gates::run(
        checked,
        "ticket",
        &worktree,
        &ticket_gates,
        &bump_env(effort.bump.as_deref()),
    )
    .await?;

    if !gates::all_passed(&runs, &ticket_gates) {
        let message = format!(
            "{}\n\nFix it, commit, then call `finish_work` again.",
            gates::failure_report(&runs)
        );

        return send_back(ticket, message).await;
    }

    let change = live_ticket_change(&ticket).await?;

    // The Effort's branch may have moved on by Loom's Tracker commits alone, which touch only its
    // docs folder, so this merge never conflicts.
    if let Some(branch) = &ticket.branch {
        let _writing = worktree_lock(&effort.worktree_path).await?;

        git::output_as(
            &author,
            &effort.worktree_path,
            &[git::AS_LOOM.as_slice(), &["merge", "--no-edit", branch]].concat(),
        )
        .await?;
    }

    freeze_ticket(ticket.id, change).await?;

    update!(ticket {
        cost_usd: estimates::session_cost(session_id).await?
    })
    .await?;
    move_ticket(ticket.id, None, ticket_state::DONE).await?;
    let taken = if ticket.branch.is_some() {
        "Loom merged this Ticket into the Effort's branch."
    } else {
        "Loom took this Ticket's work on the Effort's branch."
    };
    hub.notice(session_id, taken, "info").await?;
    hub.end(session_id).await?;

    if let Some(branch) = &ticket.branch {
        git::remove_worktree(project.repository(), &worktree, branch).await;
    }

    schedule_locked(effort.id).await
}

/// Starts a Session that fixes the review's findings or the Gates that failed.
pub async fn start_fix(effort_id: i64, source: &str) -> laravel::Result<()> {
    let effort = Effort::find_or_fail(effort_id).await?;

    if effort.is_over() {
        laravel::abort!(409, "This Effort is over.");
    }
    let project = Project::find_or_fail(effort.project_id).await?;
    let config = project_config::load(&project).await;

    let work = if source == "gates" {
        let runs = merge_gates_of(effort.id).latest_runs("merge").await?;
        let report = gates::failure_report(&runs);

        if report.is_empty() {
            laravel::abort!(409, "No Gate is failing.");
        }

        format!("Fix the failing Gate of this Effort.\n\n{report}")
    } else {
        let Some(review) = &effort.review else {
            laravel::abort!(409, "There is no review to fix.");
        };

        format!(
            "Fix the findings of this Effort's Review.\n\n```json\n{}\n```",
            serde_json::to_string_pretty(&review["findings"]).unwrap_or_default()
        )
    };

    let title = format!("Fix: {}", effort.title);
    let session = open_session(&effort, &config, kind::FIX, "fix", title, &effort.worktree_path, None).await?;
    let prompt = format!(
        "/{} {work}\n\nYou are in the Effort's Worktree, on its branch `{}`. Stay on this branch.\n\n{}",
        config.stage("fix").skill,
        effort.branch,
        design_text(&effort),
    );

    hub().await?.send(session.id, &prompt).await
}

/// An agent says its fixes are finished.
pub async fn fix_finished(session: &Session, _summary: &str) -> laravel::Result<()> {
    let Some(effort_id) = session.effort_id else {
        return Err(laravel::Error::msg("this Session belongs to no Effort"));
    };

    let mut effort = Effort::find_or_fail(effort_id).await?;
    let uncommitted = git::uncommitted(&effort.worktree_path).await?;
    let hub = hub().await?;
    let session_id = session.id;

    if !uncommitted.is_empty() {
        laravel::task::background(async move {
            let message = format!(
                "Loom can't take the fixes yet: the Worktree has uncommitted changes.\n\n```\n{uncommitted}\n```\n\n\
                 Commit them, then call `finish_work` again."
            );

            hub.send(session_id, &message).await
        })?;

        return Ok(());
    }

    if effort.stage == stage::GATES || effort.stage == stage::MERGE {
        run_merge_gates(effort.id).await?;
    } else {
        update!(effort { review_fixed: true }).await?;
    }

    hub.notice(session_id, "Loom took the fixes.", "info").await?;
    hub.changed("efforts", effort.id, effort.user_id);

    Ok(())
}

/// The Session building an Effort without Tickets says the work is finished. Loom keeps its
/// summary in place of a Spec, and the Bump it proposes unless one is set already, and the user
/// may move the Effort on to its Review. No Ticket Gates run: there are no Tickets.
pub async fn work_finished(
    mut effort: Effort,
    session_id: i64,
    summary: &str,
    bump: Option<Bump>,
    bump_reason: Option<String>,
) -> laravel::Result<()> {
    update!(effort {
        summary: summary,
        bump: effort
            .bump
            .clone()
            .or_else(|| bump.map(|bump| bump.as_str().to_owned())),
        bump_reason: effort.bump_reason.clone().or(bump_reason)
    })
    .await?;

    let hub = hub().await?;
    hub.notice(
        session_id,
        "Loom took the work. Move the Effort on to its Review when you are ready.",
        "info",
    )
    .await?;
    hub.changed("efforts", effort.id, effort.user_id);

    Ok(())
}

/// Runs the Effort's Merge Gates in the background.
pub async fn run_merge_gates(effort_id: i64) -> laravel::Result<()> {
    step(effort_id, "Running the Gates", async move {
        let effort = Effort::find_or_fail(effort_id).await?;
        let project = Project::find_or_fail(effort.project_id).await?;
        let config = project_config::load(&project).await;

        run_merge_gates_on(&landing(&effort), &config).await?;

        Ok(())
    })
    .await
}

/// Runs the Project's Merge Gates in the Worktree of a branch on its way to the Base branch.
pub(super) async fn run_merge_gates_on(landing: &Landing<'_>, config: &ProjectConfig) -> laravel::Result<Vec<GateRun>> {
    gates::run(
        landing.checked,
        "merge",
        landing.worktree,
        &config.gates_for("merge"),
        &bump_env(landing.bump),
    )
    .await
}

/// What a Gate is told about the Bump of the work it checks. Work without one counts as a patch.
fn bump_env(bump: Option<&str>) -> Vec<(&'static str, String)> {
    vec![("LOOM_BUMP", bump.unwrap_or("patch").to_owned())]
}

/// The user changes how far the Effort moves the Version, which they may until it merges.
pub async fn change_bump(mut effort: Effort, bump: Bump) -> laravel::Result<()> {
    if effort.is_over() {
        laravel::abort!(409, "This Effort is over, so its Bump is settled.");
    }

    update!(effort {
        bump: bump.as_str(),
        bump_reason: "Set by the user."
    })
    .await?;
    hub().await?.changed("efforts", effort.id, effort.user_id);

    Ok(())
}

/// A branch on its way to the Base branch, and the Worktree it is checked out in: an Effort's, or
/// any other branch Loom cut from the Base branch.
pub(super) struct Landing<'a> {
    /// Whose work the branch is, who authors the commits that land it.
    pub user_id: i64,
    pub branch: &'a str,
    pub worktree: &'a str,
    /// Whose runs of the Merge Gates these are.
    pub checked: gates::Checked,
    /// What the Merge Gates are told about the Version's Bump.
    pub bump: Option<&'a str>,
    /// The pull request the branch lands by, once it is open.
    pub pr_number: Option<i64>,
    /// The merge or squash commit's message when the branch is merged locally.
    pub message: String,
}

fn landing(effort: &Effort) -> Landing<'_> {
    Landing {
        user_id: effort.user_id,
        branch: &effort.branch,
        worktree: &effort.worktree_path,
        checked: merge_gates_of(effort.id),
        bump: effort.bump.as_deref(),
        pr_number: effort.pr_number,
        message: effort.write_up_message().unwrap_or_else(|| effort.title.clone()),
    }
}

fn merge_gates_of(effort_id: i64) -> gates::Checked {
    gates::Checked::Effort {
        effort_id,
        ticket_id: None,
    }
}

/// The PR Session handed over the title and body, so Loom pushes the branch and opens the PR.
pub async fn pull_request_written(mut effort: Effort, title: &str, body: &str) -> laravel::Result<()> {
    update!(effort {
        pr_title: title,
        pr_body: body
    })
    .await?;

    let project = Project::find_or_fail(effort.project_id).await?;

    if effort.pr_number.is_some() || project_config::load(&project).await.merge_via != MergeVia::PullRequest {
        return Ok(());
    }

    let effort_id = effort.id;

    step(effort_id, "Opening the pull request", async move {
        let effort = Effort::find_or_fail(effort_id).await?;
        let project = Project::find_or_fail(effort.project_id).await?;
        let config = project_config::load(&project).await;

        let mut closes: Vec<String> = effort
            .spec_issue
            .iter()
            .map(|issue| format!("Closes #{issue}"))
            .collect();
        closes.extend(
            tickets_of(effort.id)
                .await?
                .iter()
                .filter_map(|ticket| ticket.issue_number)
                .map(|issue| format!("Closes #{issue}")),
        );
        let body = format!(
            "{}\n\n{}",
            effort.pr_body.clone().unwrap_or_default(),
            closes.join("\n")
        );
        let identity = Identity::of_user(effort.user_id).await?;
        let (number, url) = open_pull_request(
            &landing(&effort),
            &identity,
            &config,
            &effort.write_up_title(),
            body.trim(),
        )
        .await?;

        update!(Effort::query().filter(Effort::id.eq(effort.id)) { pr_number: number, pr_url: url }).await?;

        Ok(())
    })
    .await
}

/// Pushes the branch and opens its pull request against the Base branch. Its number and URL.
pub(super) async fn open_pull_request(
    landing: &Landing<'_>,
    identity: &Identity,
    config: &ProjectConfig,
    title: &str,
    body: &str,
) -> laravel::Result<(i64, String)> {
    git::publish(
        identity,
        landing.worktree,
        &["push", "--set-upstream", "origin", landing.branch],
    )
    .await?
    .ensure_successful()?;

    github::create_pull_request(
        landing.worktree,
        identity,
        &config.base_branch,
        landing.branch,
        title,
        body,
    )
    .await
}

/// What stands in the way of merging an Effort in its Merge Stage: what its route needs, an open
/// pull request or a clean checkout on the Base branch, and its Merge Gates passed.
pub async fn merge_blocker(
    effort: &Effort,
    project: &Project,
    config: &ProjectConfig,
) -> laravel::Result<Option<String>> {
    let route = match config.merge_via {
        MergeVia::PullRequest => effort
            .pr_number
            .is_none()
            .then(|| "The pull request isn't open yet.".to_owned()),
        MergeVia::Local if effort.pr_body.is_none() => Some("The merge commit message isn't written yet.".to_owned()),
        MergeVia::Local => checkout_blocker(&effort.branch, project, config).await?,
    };

    match route {
        Some(blocker) => Ok(Some(blocker)),
        None => merge_gates_blocker(&landing(effort), config).await,
    }
}

/// Why the Project's own checkout can't take a local merge of `branch`: it must be on the Base
/// branch, with nothing uncommitted, and no untracked file where the branch adds one.
pub(super) async fn checkout_blocker(
    branch: &str,
    project: &Project,
    config: &ProjectConfig,
) -> laravel::Result<Option<String>> {
    // A Folder Project's folder is only written where the branch changed it, whatever else is in it.
    if project.is_folder() {
        return Ok(None);
    }

    let current = git::output(&project.path, &["branch", "--show-current"]).await?;
    let base = &config.base_branch;

    if current != *base {
        let on = if current.is_empty() {
            "a detached HEAD".to_owned()
        } else {
            format!("`{current}`")
        };

        return Ok(Some(format!(
            "The checkout at {} is on {on}, not the Base branch `{base}`. Switch it to `{base}` to merge.",
            project.path
        )));
    }

    let uncommitted = git::output(&project.path, &["status", "--porcelain", "--untracked-files=no"]).await?;

    if !uncommitted.is_empty() {
        return Ok(Some(format!(
            "The checkout at {} has uncommitted changes. Commit or stash them to merge.",
            project.path
        )));
    }

    // Untracked files elsewhere are the user's business, and the merge leaves them alone.
    let untracked = git::output(&project.path, &["ls-files", "-z", "--others", "--exclude-standard"]).await?;
    let added = git::output(
        &project.path,
        &[
            "diff",
            "-z",
            "--name-only",
            "--diff-filter=A",
            &format!("HEAD...{branch}"),
        ],
    )
    .await?;
    let added: HashSet<&str> = added.split('\0').filter(|path| !path.is_empty()).collect();
    let in_the_way: Vec<String> = untracked
        .split('\0')
        .filter(|path| added.contains(path))
        .map(|path| format!("`{path}`"))
        .collect();

    Ok((!in_the_way.is_empty()).then(|| {
        format!(
            "The checkout at {} has untracked files where `{branch}` adds its own: {}. Move them away to merge.",
            project.path,
            in_the_way.join(", ")
        )
    }))
}

/// Merges the Effort into its Base branch by its Project's route, once its Merge Gates have passed
/// on the commit being merged.
pub async fn merge(effort_id: i64) -> laravel::Result<()> {
    let effort = Effort::find_or_fail(effort_id).await?;
    let project = Project::find_or_fail(effort.project_id).await?;
    let config = project_config::load(&project).await;

    if effort.stage != stage::MERGE {
        laravel::abort!(409, "This Effort is not in its Merge Stage.");
    }

    if let Some(blocker) = merge_blocker(&effort, &project, &config).await? {
        laravel::abort!(409, "{blocker}");
    }

    if let Some(release) = super::releases::open_release(project.id).await? {
        laravel::abort!(
            409,
            "Release {} of this Project is under way. Merge once it is published or ended.",
            release.version
        );
    }

    step(effort_id, "Merging", async move {
        let identity = Identity::of_user(effort.user_id).await?;

        if project.is_folder() {
            // Boxed, so the Merge step stays small enough for a debug build's stack.
            Box::pin(merge_into_folder(&effort, &project, &config)).await?;
        } else {
            tracker::merging(&effort, &config).await?;

            if let Err(error) = land_effort(&effort, &identity, &project, &config).await {
                tracker::not_merged(&effort, &config).await;

                return Err(error);
            }
        }

        tracker::merged(&effort, &identity, &project, &config).await;

        let hub = hub().await?;

        for session in Session::query().filter(Session::effort_id.eq(effort.id)).get().await? {
            if session.state != session_state::ENDED {
                hub.end(session.id).await?;
            }
        }

        git::remove_worktree(project.repository(), &effort.worktree_path, &effort.branch).await;

        update!(Effort::query().filter(Effort::id.eq(effort.id)) { stage: stage::DONE }).await?;

        unblock_dependents(&effort).await
    })
    .await
}

/// Lands a git Project's Effort in the Base branch by the Project's route, and keeps its Change.
async fn land_effort(
    effort: &Effort,
    identity: &Identity,
    project: &Project,
    config: &ProjectConfig,
) -> laravel::Result<()> {
    // Taken before the merge, while the Base branch is still where the branch forked from, and
    // kept only once it merged: until then the branch lives on and its Change stays live.
    let change = live_change(effort).await?;

    land(&landing(effort), identity, project, config).await?;

    freeze(effort.id, change).await
}

/// Lands a branch in a git Project's Base branch by the Project's route: its pull request, or a
/// local Merge in the Project's own checkout.
pub(super) async fn land(
    landing: &Landing<'_>,
    identity: &Identity,
    project: &Project,
    config: &ProjectConfig,
) -> laravel::Result<()> {
    match config.merge_via {
        MergeVia::PullRequest => merge_pull_request(landing, identity, project, config).await,
        MergeVia::Local => merge_locally(landing, project, config).await,
    }
}

/// Pushes the branch's last commits, Loom's Tracker commits among them, merges its pull request,
/// deletes the branch from the remote and Fast-forwards the checkout's Base branch.
async fn merge_pull_request(
    landing: &Landing<'_>,
    identity: &Identity,
    project: &Project,
    config: &ProjectConfig,
) -> laravel::Result<()> {
    let Some(pr_number) = landing.pr_number else {
        return Err(laravel::Error::msg("The pull request isn't open yet."));
    };

    git::publish(identity, landing.worktree, &["push", "origin", landing.branch])
        .await?
        .ensure_successful()?;
    github::merge_pull_request(landing.worktree, identity, pr_number, &config.merge_method).await?;
    let _ = git::publish(identity, &project.path, &["push", "origin", "--delete", landing.branch]).await;

    checkout::fast_forward_after(landing.checked, project, identity, &config.base_branch).await
}

/// Merges the branch into the Base branch in the Project's own checkout, by the Project's merge
/// method, with the landing's message as the merge or squash commit's message. A merge that
/// conflicts is undone, leaving the checkout as it was.
async fn merge_locally(landing: &Landing<'_>, project: &Project, config: &ProjectConfig) -> laravel::Result<()> {
    let _changing = checkout::changing(&project.path);
    let author = git::Author::of_user(landing.user_id).await?;
    let message = ["-m", landing.message.as_str()];
    let branch = landing.branch;

    let merged = match config.merge_method.as_str() {
        "squash" => {
            async {
                git::output(&project.path, &["merge", "--squash", branch]).await?;
                git::output_as(&author, &project.path, &[&["commit"], message.as_slice()].concat()).await
            }
            .await
        }
        "rebase" => {
            if let Err(error) = git::output_as(&author, landing.worktree, &["rebase", &config.base_branch]).await {
                let _ = git::run(landing.worktree, &["rebase", "--abort"]).await;

                return Err(conflict(branch, &config.base_branch, error));
            }

            git::output(&project.path, &["merge", "--ff-only", branch]).await
        }
        _ => {
            git::output_as(
                &author,
                &project.path,
                &[&["merge", "--no-ff"], message.as_slice(), &[branch]].concat(),
            )
            .await
        }
    };

    if let Err(error) = merged {
        let _ = git::run(&project.path, &["reset", "--merge"]).await;

        return Err(conflict(branch, &config.base_branch, error));
    }

    Ok(())
}

/// Merges a Folder Project's Effort into its folder. Whatever stops the Merge before its Change is
/// written leaves the folder untouched, and a conflict with the folder's own changes starts a
/// Session that resolves it on the Effort's branch.
async fn merge_into_folder(effort: &Effort, project: &Project, config: &ProjectConfig) -> laravel::Result<()> {
    let mut marked_merged = false;
    let mut change = None;
    let landed = land_in_folder(project, config, &landing(effort), async {
        tracker::merging(effort, config).await?;
        marked_merged = true;
        change = live_change(effort).await?;

        Ok(())
    })
    .await;

    match landed {
        Ok(InFolder::Landed) => freeze(effort.id, change).await,
        Ok(InFolder::Conflicted) => {
            resolve_folder_conflict(effort, config).await?;

            Err(laravel::Error::msg(
                "The folder's changes since the Effort started conflict with the Effort's, so Loom left the folder \
                 untouched and started a Session to resolve the conflict on the Effort's branch. Merge again once it \
                 is done and the Gates pass.",
            ))
        }
        Err(error) => {
            if marked_merged {
                tracker::not_merged(effort, config).await;
            }

            Err(error)
        }
    }
}

/// How landing a branch in a Folder Project's folder went, when nothing failed.
pub(super) enum InFolder {
    Landed,
    /// The folder changed since the branch was cut, in ways that conflict with it. The branch and
    /// the folder are as they were, and the conflict is the caller's to have resolved.
    Conflicted,
}

/// Lands a branch in a Folder Project's folder (ADR 0007). A fresh Snapshot is merged into the
/// branch first, so what the user changed meanwhile is brought in rather than overwritten, and the
/// Merge Gates run on the result. Only then does `before_writing` run and the branch's Change get
/// written into the folder. Whatever stops it before that leaves the folder untouched.
pub(super) async fn land_in_folder(
    project: &Project,
    config: &ProjectConfig,
    landing: &Landing<'_>,
    before_writing: impl Future<Output = laravel::Result<()>>,
) -> laravel::Result<InFolder> {
    let snapshot = snapshots::take(project).await?;
    let worktree = landing.worktree;
    let before = git::head(worktree).await?;

    let merged = {
        let _writing = worktree_lock(worktree).await?;
        let message = "Merge the folder's latest Snapshot";
        let merged = git::run_as(
            &git::Author::of_user(landing.user_id).await?,
            worktree,
            &[
                git::AS_LOOM.as_slice(),
                &["merge", "--no-edit", "-m", message, &snapshot],
            ]
            .concat(),
        )
        .await?;

        if merged.failed() {
            let _ = git::run(worktree, &["merge", "--abort"]).await;
        }

        merged.successful()
    };

    if !merged {
        return Ok(InFolder::Conflicted);
    }

    if git::head(worktree).await? != before {
        run_merge_gates_on(landing, config).await?;
    }

    if let Some(blocker) = merge_gates_blocker(landing, config).await? {
        return Err(laravel::Error::msg(format!(
            "{blocker} Loom brought the folder's changes into `{}` and left the folder untouched.",
            landing.branch
        )));
    }

    snapshots::write_change(project, &snapshot, async {
        before_writing.await?;

        git::head(worktree).await
    })
    .await?;

    Ok(InFolder::Landed)
}

/// Starts a Session that merges the folder's latest Snapshot into the Effort's branch and resolves
/// the conflicts, the way a Ticket's agent resolves a conflict with the Effort's branch.
async fn resolve_folder_conflict(effort: &Effort, config: &ProjectConfig) -> laravel::Result<()> {
    let base = &config.base_branch;
    let title = format!("Merge the folder: {}", effort.title);
    let session = open_session(effort, config, kind::FIX, "fix", title, &effort.worktree_path, None).await?;
    let prompt = format!(
        "/{skill} The folder of this Effort's Project changed while the Effort ran, and those changes conflict with \
         the Effort's. Loom took a Snapshot of the folder onto `{base}`. Run `git merge {base}` in this Worktree, \
         resolve the conflicts so that both sides' behaviour survives, run the tests, commit the merge, then call \
         `finish_work`.\n\nYou are in the Effort's Worktree, on its branch `{branch}`. Stay on this branch.\n\n{spec}",
        skill = config.stage("fix").skill,
        branch = effort.branch,
        spec = design_text(effort),
    );

    hub().await?.send(session.id, &prompt).await
}

fn conflict(branch: &str, base_branch: &str, error: laravel::Error) -> laravel::Error {
    laravel::Error::msg(format!(
        "`{branch}` doesn't merge cleanly into `{base_branch}`, so Loom left the checkout as it was: {error}"
    ))
}

/// Ends an Effort that won't be merged, and cleans up after it: its Sessions end, its pending
/// Drafts are dropped, its Worktrees and branches go, here and on the remote, and its pull request
/// and issues are closed. What it recorded stays readable.
pub async fn end(effort_id: i64) -> laravel::Result<()> {
    let effort = Effort::find_or_fail(effort_id).await?;

    if effort.is_over() {
        laravel::abort!(409, "This Effort is already over.");
    }

    step(effort_id, "Ending the Effort", async move {
        end_now(&effort).await?;
        unblock_dependents(&effort).await
    })
    .await
}

/// Ends the Effort without asking whether it may be: the work of `end`, and of `delete` for an
/// Effort that isn't over yet. Leaves telling its Blocked Efforts to the caller.
async fn end_now(effort: &Effort) -> laravel::Result<()> {
    let project = Project::find_or_fail(effort.project_id).await?;
    let config = project_config::load(&project).await;

    // Ended first, so neither the scheduler nor a Ticket being checked starts anything new.
    update!(Effort::query().filter(Effort::id.eq(effort.id)) { ended_at: laravel::now() }).await?;
    let _guard = lock(effort.id).await?;
    let hub = hub().await?;

    for session in Session::query().filter(Session::effort_id.eq(effort.id)).get().await? {
        if session.state != session_state::ENDED {
            hub.notice(
                session.id,
                "Loom ended this Session because its Effort was ended.",
                "info",
            )
            .await?;
            hub.end(session.id).await?;
        }
    }

    update!(Draft::query().filter(Draft::effort_id.eq(effort.id) & Draft::status.eq(draft_status::PENDING)) {
        status: draft_status::SUPERSEDED,
    })
    .await?;

    // What was left, uncommitted work included, stays readable once the Worktrees are gone.
    let tickets = tickets_of(effort.id).await?;

    // A Ticket that merged has its Change kept already, and whatever is left of its Worktree
    // no longer holds it.
    for ticket in tickets.iter().filter(|ticket| ticket.frozen_patch.is_none()) {
        if let Err(error) = async { freeze_ticket(ticket.id, live_ticket_change(ticket).await?).await }.await {
            laravel::report(error);
        }
    }

    if effort.frozen_patch.is_none()
        && let Err(error) = async { freeze(effort.id, live_change(effort).await?).await }.await
    {
        laravel::report(error);
    }

    for ticket in tickets {
        if let (Some(worktree), Some(branch)) = (&ticket.worktree_path, &ticket.branch) {
            git::remove_worktree(project.repository(), worktree, branch).await;
        }
    }

    git::remove_worktree(project.repository(), &effort.worktree_path, &effort.branch).await;
    let identity = Identity::of_user(effort.user_id).await?;
    withdraw(&project, &identity, &config, &effort.branch, effort.pr_number).await;
    tracker::ended(effort, &identity, &project, &config).await;

    Ok(())
}

/// Deletes the Effort: Ends it first unless it is over already, then forgets it for good, with
/// its Sessions and their Transcripts, its Tickets, Drafts, Gates' results and Retros. What it
/// merged stays merged.
pub async fn delete(effort_id: i64) -> laravel::Result<()> {
    let effort = Effort::find_or_fail(effort_id).await?;

    if effort.is_over() {
        return forget(effort).await;
    }

    step(effort_id, "Deleting the Effort", async move {
        end_now(&effort).await?;
        forget(effort).await
    })
    .await
}

/// Removes every trace of an Effort that is over from Loom's database, and tells its Blocked
/// Efforts it is gone.
async fn forget(effort: Effort) -> laravel::Result<()> {
    let _guard = lock(effort.id).await?;
    let hub = hub().await?;

    super::retros::delete_of_effort(effort.id).await?;

    for session in Session::query().filter(Session::effort_id.eq(effort.id)).get().await? {
        hub.delete(session.id).await?;
    }

    Ticket::query().filter(Ticket::effort_id.eq(effort.id)).delete().await?;
    Draft::query().filter(Draft::effort_id.eq(effort.id)).delete().await?;
    GateRun::query()
        .filter(GateRun::effort_id.eq(effort.id))
        .delete()
        .await?;
    Effort::query().filter(Effort::id.eq(effort.id)).delete().await?;

    unblock_dependents(&effort).await?;
    hub.changed("efforts", effort.id, effort.user_id);

    Ok(())
}

/// Takes work that won't merge off the remote, when the Project merges through pull requests: its
/// pull request closes and its branch there goes.
pub(super) async fn withdraw(
    project: &Project,
    identity: &Identity,
    config: &ProjectConfig,
    branch: &str,
    pr_number: Option<i64>,
) {
    if config.merge_via != MergeVia::PullRequest {
        return;
    }

    if let Some(pr_number) = pr_number
        && let Err(error) = github::close_pull_request(&project.path, identity, pr_number).await
    {
        laravel::report(error);
    }

    let _ = git::publish(identity, &project.path, &["push", "origin", "--delete", branch]).await;
}

/// The patch of the Effort's Change: the copy Loom froze before its branch went, or else what
/// its pull request contains plus the uncommitted and untracked work in its Worktree. Nothing once
/// its Worktree is gone without a frozen copy.
pub async fn change(effort: &Effort) -> laravel::Result<Option<String>> {
    match &effort.frozen_patch {
        Some(patch) => Ok(Some(patch.clone())),
        None => live_change(effort).await,
    }
}

async fn live_change(effort: &Effort) -> laravel::Result<Option<String>> {
    if !std::path::Path::new(&effort.worktree_path).is_dir() {
        return Ok(None);
    }

    let project = Project::find_or_fail(effort.project_id).await?;
    let config = project_config::load(&project).await;
    let base = base_ref(&project, &config).await;

    git::change(&effort.worktree_path, &base, None).await.map(Some)
}

/// The ref the Project's Efforts are cut from and compared against. One that merges through pull
/// requests lands on the remote, so the remote's Base branch counts and a stale local one doesn't.
/// One that merges locally lands in the local Base branch, which the remote never sees.
pub(super) async fn base_ref(project: &Project, config: &ProjectConfig) -> String {
    match config.merge_via {
        MergeVia::PullRequest => git::base_ref(project.repository(), &config.base_branch).await,
        MergeVia::Local => config.base_branch.clone(),
    }
}

/// The patch of the Ticket's Change: the copy Loom froze before its branch went, or else its
/// Worktree against the Effort's branch. Loom merges that branch into the Ticket before checking
/// it, so the merge-base leaves out other Tickets' work. A Ticket working in the Effort's Worktree
/// is measured from the commit it started from instead. Nothing without either.
pub async fn ticket_change(ticket: &Ticket) -> laravel::Result<Option<String>> {
    match &ticket.frozen_patch {
        Some(patch) => Ok(Some(patch.clone())),
        None => live_ticket_change(ticket).await,
    }
}

async fn live_ticket_change(ticket: &Ticket) -> laravel::Result<Option<String>> {
    let Some(worktree) = ticket
        .worktree_path
        .as_deref()
        .filter(|path| std::path::Path::new(path).is_dir())
    else {
        return Ok(None);
    };
    let effort = Effort::find_or_fail(ticket.effort_id).await?;
    let project = Project::find_or_fail(effort.project_id).await?;
    let config = project_config::load(&project).await;
    // Loom's own Tracker commits are no part of what the Ticket did.
    let tracker_files = tracker::files_folder(&effort, &config);
    let against = ticket.started_from.as_deref().unwrap_or(&effort.branch);

    git::change(worktree, against, tracker_files.as_deref()).await.map(Some)
}

/// Keeps the Effort's Change for good, for when its branch and Worktree are gone.
async fn freeze(effort_id: i64, change: Option<String>) -> laravel::Result<()> {
    if let Some(patch) = change {
        update!(Effort::query().filter(Effort::id.eq(effort_id)) { frozen_patch: patch }).await?;
    }

    Ok(())
}

/// Moves a Ticket to another state, only from `from` when one is given, and publishes the move on
/// the Tracker. Every move of a Ticket goes through here, so the Local Tracker's files miss none.
/// Whether the Ticket moved.
async fn move_ticket(ticket_id: i64, from: Option<&str>, to: &str) -> laravel::Result<bool> {
    let mut moving = Ticket::query().filter(Ticket::id.eq(ticket_id));

    if let Some(from) = from {
        moving = moving.filter(Ticket::state.eq(from));
    }

    let moved = update!(moving { state: to }).await? > 0;

    if moved {
        tracker::ticket_changed(ticket_id).await;
    }

    Ok(moved)
}

/// Keeps the Ticket's Change for good, for when its branch and Worktree are gone.
async fn freeze_ticket(ticket_id: i64, change: Option<String>) -> laravel::Result<()> {
    if let Some(patch) = change {
        update!(Ticket::query().filter(Ticket::id.eq(ticket_id)) { frozen_patch: patch }).await?;
    }

    Ok(())
}

/// A turn of this Session ended. A Ticket whose agent stopped without finishing waits for the user.
pub async fn turn_ended(session: &Session) -> laravel::Result<()> {
    if session.kind == kind::IMPLEMENT
        && let Some(ticket_id) = session.ticket_id
    {
        let stuck = move_ticket(ticket_id, Some(ticket_state::RUNNING), ticket_state::STUCK).await?;

        if stuck && let Some(effort_id) = session.effort_id {
            hub().await?.changed("efforts", effort_id, session.user_id);
        }
    }

    Ok(())
}

/// The user wrote to this Session. A stuck Ticket is being worked on again.
pub async fn message_sent(session: &Session) -> laravel::Result<()> {
    if let Some(ticket_id) = session.ticket_id {
        move_ticket(ticket_id, Some(ticket_state::STUCK), ticket_state::RUNNING).await?;
    }

    Ok(())
}

/// Why the branch may not merge yet, if the Merge Gates haven't all passed on its current commit.
pub(super) async fn merge_gates_blocker(
    landing: &Landing<'_>,
    config: &ProjectConfig,
) -> laravel::Result<Option<String>> {
    let declared = config.gates_for("merge");

    if declared.is_empty() {
        return Ok(None);
    }

    let head = git::head(landing.worktree).await?;
    let runs = landing.checked.latest_runs("merge").await?;

    for gate in &declared {
        match runs.iter().find(|run| run.name == gate.name) {
            Some(run) if run.head_sha.as_deref() != Some(head.as_str()) => {
                return Ok(Some(
                    "The branch has changed since the Gates last ran. Run them again.".to_owned(),
                ));
            }
            Some(run) if run.status == crate::models::gate_run::status::PASSED => {}
            Some(run) if run.status == crate::models::gate_run::status::RUNNING => {
                return Ok(Some("The Gates are still running.".to_owned()));
            }
            Some(run) => return Ok(Some(format!("The Gate `{}` did not pass.", run.name))),
            None => return Ok(Some(format!("The Gate `{}` hasn't run yet.", gate.name))),
        }
    }

    Ok(None)
}

/// Runs one of Loom's own steps on an Effort in the background, showing it as the Effort's `busy`
/// line while it runs and as its `error` if it fails. The Effort is busy from the moment this
/// returns, so the user's next click can't overtake the step.
async fn step(
    effort_id: i64,
    label: &'static str,
    work: impl Future<Output = laravel::Result<()>> + Send + 'static,
) -> laravel::Result<()> {
    let effort = Effort::find_or_fail(effort_id).await?;

    if effort.ended_at.is_some() {
        laravel::abort!(409, "This Effort has ended.");
    }

    let owner = effort.user_id;
    update!(Effort::query().filter(Effort::id.eq(effort_id)) { busy: label, error: None::<String> }).await?;
    let hub = hub().await?;
    hub.changed("efforts", effort_id, owner);

    laravel::task::background(async move {
        let outcome = work.await;
        let error = outcome.as_ref().err().map(|error| format!("{label} failed: {error}"));

        update!(Effort::query().filter(Effort::id.eq(effort_id)) { busy: None::<String>, error: error }).await?;
        hub.changed("efforts", effort_id, owner);

        outcome
    })
}

async fn open_session(
    effort: &Effort,
    config: &ProjectConfig,
    session_kind: &'static str,
    stage_name: &str,
    title: String,
    cwd: &str,
    ticket_id: Option<i64>,
) -> laravel::Result<Session> {
    let setup = config.stage(stage_name);
    let (model, reasoning_level) = match &effort.stage_model {
        Some(model) => (Some(model.clone()), effort.stage_reasoning_level.clone()),
        None => (setup.model, setup.reasoning_level),
    };

    create_session(NewSession {
        user_id: effort.user_id,
        project_id: Some(effort.project_id),
        effort_id: Some(effort.id),
        ticket_id,
        map_id: None,
        decision_id: None,
        kind: session_kind,
        title,
        cwd: cwd.to_owned(),
        permission_mode: setup.permission_mode,
        model,
        reasoning_level,
    })
    .await
}

/// Creates one of the factory's Sessions, an Effort's or a Map's, at the Profile's default
/// Reasoning level for its model unless it names one.
pub(super) async fn create_session(session: NewSession) -> laravel::Result<Session> {
    let hub = hub().await?;
    let profile_id = Profile::current_id(session.user_id).await?;
    let reasoning_level = session
        .reasoning_level
        .clone()
        .or_else(|| hub.default_reasoning_level(profile_id, session.model.as_deref()));

    hub.create(NewSession {
        reasoning_level,
        ..session
    })
    .await
}

/// The Effort's most recent Session of a kind.
async fn session_of(effort_id: i64, session_kind: &str) -> laravel::Result<Option<Session>> {
    Session::query()
        .filter(Session::effort_id.eq(effort_id) & Session::kind.eq(session_kind))
        .order_by(Session::id.desc())
        .first()
        .await
}

pub async fn tickets_of(effort_id: i64) -> laravel::Result<Vec<Ticket>> {
    Ticket::query()
        .filter(Ticket::effort_id.eq(effort_id))
        .order_by(Ticket::position.asc())
        .get()
        .await
}

fn spec_text(effort: &Effort) -> String {
    let issue = effort
        .spec_issue
        .map(|issue| format!(" (issue #{issue})"))
        .unwrap_or_default();

    format!(
        "# Spec: {}{issue}\n\n{}",
        effort.spec_title.as_deref().unwrap_or(&effort.title),
        effort
            .spec_body
            .as_deref()
            .unwrap_or("(No Spec was written for this Effort.)")
    )
}

/// What the Effort set out to do: its Spec, on a Quick Effort the design agreed in its Grill
/// Session and the summary of what was built, or on a Bug Effort its bug report and the summary of
/// the diagnosis and fix.
fn design_text(effort: &Effort) -> String {
    if effort.route == route::BUG {
        return format!(
            "# The bug report\n\n{}\n\n# Summary of the diagnosis and fix\n\n{}",
            effort.idea.trim(),
            effort
                .summary
                .as_deref()
                .unwrap_or("(The diagnosis has no summary yet.)"),
        );
    }

    if effort.route != route::QUICK {
        return spec_text(effort);
    }

    format!(
        "# The design agreed in the Grill\n\n{}\n\n# Summary of what was built\n\n{}",
        effort
            .agreement
            .as_deref()
            .unwrap_or("(Loom kept no closing message from the Grill.)"),
        effort.summary.as_deref().unwrap_or("(The work has no summary yet.)"),
    )
}

/// What Review checks the Effort's whole change against and its Merge write-up tells of: its
/// design, and its Tickets on an Effort that has them.
async fn brief(effort: &Effort) -> laravel::Result<String> {
    if effort.route != route::FULL {
        return Ok(design_text(effort));
    }

    Ok(format!("{}\n\n{}", spec_text(effort), tickets_text(effort.id).await?))
}

/// What Claude Code said in the Session's last turn, its sub-agents' words left out.
async fn closing_message(session_id: i64) -> laravel::Result<Option<String>> {
    let events = TranscriptEvent::query()
        .filter(TranscriptEvent::session_id.eq(session_id) & TranscriptEvent::kind.is_in(["user", "assistant_text"]))
        .order_by(TranscriptEvent::seq.desc())
        .get()
        .await?;
    let mut said: Vec<&str> = events
        .iter()
        .take_while(|event| event.kind != "user")
        .filter(|event| event.data["parent_tool_use_id"].is_null())
        .filter_map(|event| event.data["text"].as_str())
        .collect();
    said.reverse();

    Ok((!said.is_empty()).then(|| said.join("\n\n")))
}

async fn tickets_text(effort_id: i64) -> laravel::Result<String> {
    let tickets: Vec<String> = tickets_of(effort_id)
        .await?
        .iter()
        .map(|ticket| {
            format!(
                "## Ticket {}: {}\n\n{}\n\n{}",
                ticket.position,
                ticket.title,
                ticket.what_to_build,
                checklist(&ticket.criteria())
            )
        })
        .collect();

    Ok(format!("# Tickets\n\n{}", tickets.join("\n\n")))
}

pub(super) fn checklist(criteria: &[String]) -> String {
    criteria
        .iter()
        .map(|criterion| format!("- [ ] {criterion}"))
        .collect::<Vec<_>>()
        .join("\n")
}

/// Cuts `branch` and its Worktree from the Base branch as it is now: from the remote's, when the
/// Project merges through pull requests, and in a Folder Project from a fresh Snapshot of the folder.
pub(super) async fn cut_from_base(
    project: &Project,
    config: &ProjectConfig,
    identity: &Identity,
    branch: &str,
    worktree: &str,
) -> laravel::Result<()> {
    if project.is_folder() {
        snapshots::take(project).await?;
    } else if config.merge_via == MergeVia::PullRequest {
        let _ = git::fetch(identity, &project.path, &["fetch", "origin", &config.base_branch]).await;
    }

    let base = base_ref(project, config).await;

    cut(project, config, branch, worktree, &base).await
}

/// Cuts `branch` and its Worktree from `from`, in the Project's repository (Loom's own, in a
/// Folder Project), with the Project's links in place. Nothing is left behind when that fails.
pub(super) async fn cut(
    project: &Project,
    config: &ProjectConfig,
    branch: &str,
    worktree: &str,
    from: &str,
) -> laravel::Result<()> {
    git::add_worktree(project.repository(), worktree, branch, from).await?;

    if let Err(error) = links::create(project, config, worktree).await {
        git::remove_worktree(project.repository(), worktree, branch).await;

        return Err(error);
    }

    Ok(())
}

/// Where the Worktree named `slug` goes: under the Project's `.loom` folder, or for a Folder Project
/// in Loom's home, so nothing appears in the folder.
pub(super) fn worktree_path(project: &Project, slug: &str) -> laravel::Result<String> {
    let path = if project.is_folder() {
        let home = laravel::config().section::<crate::config::loom::Loom>().home_path();

        std::path::absolute(home.join("worktrees").join(slug))?
    } else {
        std::path::Path::new(&project.path)
            .join(".loom")
            .join("worktrees")
            .join(slug)
    };

    Ok(path.display().to_string())
}

pub(super) fn slugify(title: &str) -> String {
    let mut slug = String::new();

    for character in title.chars() {
        if character.is_ascii_alphanumeric() {
            slug.push(character.to_ascii_lowercase());
        } else if !slug.ends_with('-') && !slug.is_empty() {
            slug.push('-');
        }

        if slug.len() >= 40 {
            break;
        }
    }

    let slug = slug.trim_end_matches('-');

    if slug.is_empty() {
        "effort".to_owned()
    } else {
        slug.to_owned()
    }
}

/// How the Effort's pending Draft or stuck Ticket shows in lists: it waits on the user. So does a
/// Blocked Effort that only the user's start holds back.
pub async fn needs_you(effort: &Effort) -> laravel::Result<bool> {
    if effort.ended_at.is_some() {
        return Ok(false);
    }

    if is_startable(effort).await? {
        return Ok(true);
    }

    let pending_drafts = Draft::query()
        .filter(Draft::effort_id.eq(effort.id) & Draft::status.eq(draft_status::PENDING))
        .count()
        .await?;
    let stuck = Ticket::query()
        .filter(Ticket::effort_id.eq(effort.id) & Ticket::state.eq(ticket_state::STUCK))
        .count()
        .await?;
    let waiting = Session::query()
        .filter(
            Session::effort_id.eq(effort.id)
                & Session::state.is_in([session_state::NEEDS_YOU, session_state::INTERRUPTED]),
        )
        .count()
        .await?;

    Ok(pending_drafts + stuck + waiting > 0 || effort.error.is_some())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_title_becomes_a_branch_safe_slug() {
        assert_eq!(slugify("Add CSV export (v2)!"), "add-csv-export-v2");
        assert_eq!(slugify("  ---  "), "effort");
        assert!(slugify(&"long word ".repeat(20)).len() <= 40);
    }
}
