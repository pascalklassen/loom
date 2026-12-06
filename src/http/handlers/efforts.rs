use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use serde_json::json;

use crate::factory::project_config::{self, ProjectConfig};
use crate::factory::{changes, efforts, estimates, maps, retros, tracker};
use crate::models::effort::{route, stage};
use crate::models::{Draft, Effort, EffortPolicy, GateRun, Map, Profile, Project, Session, User};
use crate::sessions::SessionHub;

#[laravel::input]
#[validate(anyone)]
pub struct NewEffort {
    /// Optional only for an Effort that begins with an Architecture scan, which is titled after the
    /// scan's pick later.
    #[validate(max_length(120))]
    title: Option<String>,
    /// The idea, or for an Architecture scan the direction it looks in.
    idea: Option<String>,
    #[validate(one_of("full", "quick", "bug"))]
    route: Option<String>,
    /// Whether the Effort begins with an Architecture scan: its Grill opens with one, on the Full Route.
    architecture: Option<bool>,
    model: Option<String>,
    #[validate(one_of("low", "medium", "high", "xhigh", "max"))]
    reasoning_level: Option<String>,
    /// The Issue of the Project's Tracker the Effort is started from.
    issue: Option<i64>,
}

/// Starts an Effort in the Project and opens its first Stage: Grill, or Diagnose for a bug.
pub async fn store(
    Authenticated(user): Authenticated<User>,
    project: Project,
    Valid(input): Valid<NewEffort>,
) -> laravel::Result<Redirect> {
    let architecture = input.architecture.unwrap_or(false);
    let title = match input.title.as_deref().map(str::trim).filter(|title| !title.is_empty()) {
        Some(title) => title,
        None if architecture => efforts::ARCHITECTURE_TITLE,
        None => laravel::validation::invalid!(title => "Give the Effort a title."),
    };
    let route = match input.route.as_deref() {
        None | Some(route::FULL) if architecture => route::FULL,
        _ if architecture => laravel::validation::invalid!(route => "An Architecture scan begins a Full Effort."),
        Some(route) => route,
        None => route::QUICK,
    };
    let choice = input.model.map(|model| efforts::ModelChoice {
        model,
        reasoning_level: input.reasoning_level,
    });

    match efforts::start(
        &user,
        &project,
        efforts::Start {
            title,
            idea: input.idea.as_deref().unwrap_or_default().trim(),
            route,
            architecture,
        },
        choice,
        input.issue,
    )
    .await
    {
        Ok(effort) => Ok(Redirect::to(format!("/efforts/{}", effort.id))),
        Err(error) => {
            inertia::flash("error", format!("Loom couldn't start the Effort: {error}"))?;

            Ok(Redirect::back())
        }
    }
}

pub async fn show(
    Authenticated(user): Authenticated<User>,
    effort: Effort,
    hub: Inject<SessionHub>,
) -> laravel::Result<Page> {
    user.authorize(EffortPolicy::drive, &effort).await?;
    let project = Project::find_or_fail(effort.project_id).await?;
    let config = project_config::load(&project).await;
    let next = efforts::next(&effort, &config).await?;

    let drafts = Draft::query()
        .filter(Draft::effort_id.eq(effort.id))
        .order_by(Draft::id.desc())
        .get()
        .await?;
    let gate_runs = GateRun::query()
        .filter(GateRun::effort_id.eq(effort.id))
        .order_by(GateRun::id.desc())
        .limit(60)
        .get()
        .await?;

    let (retros, can_retro) = retros::of_effort(&effort, &project).await?;
    let change = totals(efforts::change(&effort).await);
    let merge_blocked = if effort.stage == stage::MERGE && !effort.is_over() {
        efforts::merge_blocker(&effort, &project, &config).await?
    } else {
        None
    };

    let spec = effort.spec_body.as_ref().map(|body| {
        json!({
            "title": effort.spec_title.clone().unwrap_or_else(|| effort.title.clone()),
            "body": body,
            "issue_number": effort.spec_issue,
            "issue_url": tracker::issue_url(&config, effort.spec_issue),
            "path": tracker::spec_path(&effort, &config),
        })
    });
    let review = effort.review.as_ref().map(
        |review| json!({ "summary": review["summary"], "findings": review["findings"], "fixed": effort.review_fixed }),
    );
    let pr = effort.pr_body.as_ref().map(|body| {
        json!({
            "title": effort.write_up_title(),
            "body": body,
            // For the user to copy into their own commit.
            "message": effort.write_up_message(),
            "number": effort.pr_number,
            "url": effort.pr_url,
        })
    });

    Ok(inertia::render(
        "Efforts/Show",
        props! {
            effort => json!({
                "id": effort.id,
                "title": effort.title,
                "idea": effort.idea,
                "route": effort.route,
                "architecture": effort.architecture,
                "recommended_route": effort.recommended_route,
                "route_reason": effort.route_reason,
                "summary": effort.summary,
                "stages": route::stages(&effort.route),
                "stage": effort.stage,
                "blocked": effort.blocked,
                "blocked_by": blockers_of(&effort).await?,
                "startable": efforts::is_startable(&effort).await?,
                "notices": efforts::ended_blocker_notices(&effort).await?,
                "map": handed_off_by(&effort).await?,
                "issue_number": effort.issue_number,
                "issue_url": tracker::issue_url(&config, effort.issue_number),
                "branch": effort.branch,
                "busy": effort.busy,
                "error": effort.error,
                "fast_forward_failed": effort.fast_forward_failed,
                "spec": spec,
                "review": review,
                "pr": pr,
                "next": next,
                "ended_at": effort.ended_at,
                "bump": effort.bump,
                "bump_reason": effort.bump_reason,
                "release_id": effort.release_id,
                "change": change,
                "merge_blocked": merge_blocked,
            }),
            project => json!({
                "id": project.id,
                "name": project.name,
                "base_branch": config.base_branch,
                "tracker": config.tracker,
                "merge_via": config.merge_via,
                "folder": project.is_folder(),
                "versioned": config.versioning.is_some(),
            }),
            claude => hub.info(Profile::current_id(effort.user_id).await?),
            sessions => sessions_of(&effort).await?,
            drafts,
            tickets => tickets_of(&effort, &config, &hub).await?,
            gates => config.gates,
            gate_runs,
            retros, can_retro,
        },
    ))
}

/// The Map that handed the Effort off, and the Decisions of it the Effort rests on.
async fn handed_off_by(effort: &Effort) -> laravel::Result<Option<serde_json::Value>> {
    let Some(map_id) = effort.map_id else {
        return Ok(None);
    };
    let Some(map) = Map::find(map_id).await? else {
        return Ok(None);
    };
    let rests_on = effort.rests_on();
    let decisions: Vec<_> = maps::decisions_of(map.id)
        .await?
        .into_iter()
        .filter(|decision| rests_on.contains(&decision.id))
        .map(|decision| json!({ "id": decision.id, "title": decision.title, "gist": decision.gist }))
        .collect();

    Ok(Some(
        json!({ "id": map.id, "title": map.title, "decisions": decisions }),
    ))
}

/// The Efforts blocking this one, and how far each has come.
async fn blockers_of(effort: &Effort) -> laravel::Result<Vec<serde_json::Value>> {
    Ok(efforts::blockers_of(effort)
        .await?
        .into_iter()
        .map(|blocker| {
            json!({
                "id": blocker.id,
                "title": blocker.title,
                "route": blocker.route,
                "stage": blocker.stage,
                "blocked": blocker.blocked,
                "ended": blocker.ended_at.is_some(),
            })
        })
        .collect())
}

/// The Effort's Sessions, each with what its side panel shows.
async fn sessions_of(effort: &Effort) -> laravel::Result<Vec<serde_json::Value>> {
    let sessions = Session::query()
        .filter(Session::effort_id.eq(effort.id))
        .order_by(Session::id.asc())
        .get()
        .await?;
    let mut shown = Vec::with_capacity(sessions.len());

    for session in sessions {
        let mut session_shown = serde_json::to_value(&session)?;
        session_shown["details"] = session.details(Some(effort)).await?;
        session_shown["changes"] = session.changed_files().await?;
        shown.push(session_shown);
    }

    Ok(shown)
}

/// The Effort's Tickets, each with its estimate, the size of its Change and where it was published.
async fn tickets_of(
    effort: &Effort,
    config: &ProjectConfig,
    hub: &SessionHub,
) -> laravel::Result<Vec<serde_json::Value>> {
    let tickets = efforts::tickets_of(effort.id).await?;
    let mut extras = Vec::with_capacity(tickets.len());

    for ticket in &tickets {
        extras.push(json!({
            "change": totals(efforts::ticket_change(ticket).await),
            "issue_url": tracker::issue_url(config, ticket.issue_number),
            "path": tracker::ticket_path(effort, config, ticket),
        }));
    }

    Ok(estimates::shown(effort.user_id, tickets, hub)
        .await?
        .into_iter()
        .zip(extras)
        .map(|(mut ticket, extras)| {
            for (key, value) in extras.as_object().into_iter().flatten() {
                ticket[key] = value.clone();
            }
            ticket
        })
        .collect())
}

/// The size of a Change, or nothing when it is empty or git couldn't tell.
fn totals(patch: laravel::Result<Option<String>>) -> Option<changes::Totals> {
    match patch {
        Ok(patch) => changes::totals(&changes::summarise(&patch.unwrap_or_default())),
        Err(error) => {
            laravel::report(error);
            None
        }
    }
}

/// Ends the Effort and cleans up after it.
pub async fn destroy(Authenticated(user): Authenticated<User>, effort: Effort) -> laravel::Result<Redirect> {
    user.authorize(EffortPolicy::drive, &effort).await?;
    if effort.busy.is_some() {
        return super::back(Err(laravel::Error::msg("Loom is still busy with this Effort.")));
    }

    super::back(efforts::end(effort.id).await)
}
