use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use serde_json::json;

use crate::factory::{changes, efforts, estimates, github, project_config};
use crate::models::{Account, Draft, Effort, GateRun, Project, Session};
use crate::sessions::SessionHub;

#[laravel::input]
#[validate(anyone)]
pub struct NewEffort {
    #[validate(required, max_length(120))]
    title: String,
    idea: Option<String>,
    model: Option<String>,
    #[validate(one_of("low", "medium", "high", "xhigh", "max"))]
    reasoning_level: Option<String>,
}

/// Starts an Effort in the Project and opens its Grill.
pub async fn store(project: Project, Valid(input): Valid<NewEffort>) -> laravel::Result<Redirect> {
    let choice = input.model.map(|model| efforts::ModelChoice {
        model,
        reasoning_level: input.reasoning_level,
    });

    match efforts::start(
        &project,
        input.title.trim(),
        input.idea.unwrap_or_default().trim(),
        choice,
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

pub async fn show(effort: Effort, hub: Inject<SessionHub>) -> laravel::Result<Page> {
    let project = Project::find_or_fail(effort.project_id).await?;
    let config = project_config::load(&project.path).await;
    let repository = github::repository_url(&project.path).await;
    let next = efforts::next(&effort, &config, repository.is_some()).await?;

    let sessions = Session::query()
        .filter(Session::effort_id.eq(effort.id))
        .order_by(Session::id.asc())
        .get()
        .await?;
    let mut shown_sessions = Vec::with_capacity(sessions.len());
    for session in sessions {
        let mut shown = serde_json::to_value(&session)?;
        shown["details"] = super::sessions::details(&session, Some(&effort)).await?;
        shown["changes"] = super::sessions::changes(&session).await?;
        shown_sessions.push(shown);
    }
    let drafts = Draft::query()
        .filter(Draft::effort_id.eq(effort.id))
        .order_by(Draft::id.desc())
        .get()
        .await?;
    let tickets = efforts::tickets_of(effort.id).await?;
    let gate_runs = GateRun::query()
        .filter(GateRun::effort_id.eq(effort.id))
        .order_by(GateRun::id.desc())
        .limit(60)
        .get()
        .await?;

    let change = totals(efforts::change(&effort).await);
    let mut ticket_changes = Vec::with_capacity(tickets.len());
    for ticket in &tickets {
        ticket_changes.push(totals(efforts::ticket_change(ticket).await));
    }

    let issue_url = |issue: i64| {
        repository
            .as_ref()
            .map(|repository| format!("{repository}/issues/{issue}"))
    };

    let spec = effort.spec_body.as_ref().map(|body| {
        json!({
            "title": effort.spec_title.clone().unwrap_or_else(|| effort.title.clone()),
            "body": body,
            "issue_number": effort.spec_issue,
            "issue_url": effort.spec_issue.and_then(issue_url),
        })
    });
    let review = effort.review.as_ref().map(
        |review| json!({ "summary": review["summary"], "findings": review["findings"], "fixed": effort.review_fixed }),
    );
    let pr = effort.pr_body.as_ref().map(|body| {
        json!({
            "title": effort.pr_title.clone().unwrap_or_else(|| effort.title.clone()),
            "body": body,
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
                "stage": effort.stage,
                "branch": effort.branch,
                "busy": effort.busy,
                "error": effort.error,
                "spec": spec,
                "review": review,
                "pr": pr,
                "next": next,
                "ended_at": effort.ended_at,
                "bump": effort.bump,
                "bump_reason": effort.bump_reason,
                "release_id": effort.release_id,
                "change": change,
            }),
            project => json!({
                "id": project.id,
                "name": project.name,
                "base_branch": config.base_branch,
                "has_remote": repository.is_some(),
                "versioned": config.versioning.is_some(),
            }),
            claude => hub.info(Account::current_id().await?),
            sessions => shown_sessions,
            drafts,
            tickets => estimates::shown(tickets, &hub)
                .await?
                .into_iter()
                .zip(ticket_changes)
                .map(|(mut ticket, change)| {
                    ticket["change"] = json!(change);
                    ticket
                })
                .collect::<Vec<_>>(),
            gates => config.gates,
            gate_runs,
        },
    ))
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
pub async fn destroy(effort: Effort) -> laravel::Result<Redirect> {
    if effort.busy.is_some() {
        return super::back(Err(laravel::Error::msg("Loom is still busy with this Effort.")));
    }

    super::back(efforts::end(effort.id).await)
}
