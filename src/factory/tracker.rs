//! Where Loom publishes an Effort's Spec and Tickets, and a Map with its Decisions: GitHub issues,
//! or Markdown files the Local Tracker renders from the database and commits on the Effort's or the
//! Map's branch. The Stages and Maps publish only through here, so another Tracker is added here
//! alone.

use std::collections::HashMap;
use std::path::Path;

use laravel::model::update;
use serde::Serialize;

use super::efforts::{checklist, slugify, tickets_of};
use super::github::Identity;
use super::maps::decisions_of;
use super::project_config::{ProjectConfig, Tracker};
use super::{git, github};
use crate::models::decision::state as decision_state;
use crate::models::map::state as map_state;
use crate::models::ticket::state as ticket_state;
use crate::models::{Decision, Effort, Map, Project, Ticket};

/// Publishes the Effort's approved Spec.
pub async fn publish_spec(effort_id: i64) -> laravel::Result<()> {
    let (effort, project, config) = load(effort_id).await?;

    match config.tracker {
        Tracker::Github => {
            let title = effort.spec_title.clone().unwrap_or_else(|| effort.title.clone());
            let body = effort.spec_body.clone().unwrap_or_default();
            let identity = Identity::of_user(effort.user_id).await?;
            let issue = github::create_issue(&project.path, &identity, &title, &body).await?;

            update!(Effort::query().filter(Effort::id.eq(effort.id)) { spec_issue: issue }).await?;

            Ok(())
        }
        Tracker::Local => {
            let message = format!("docs: publish the Spec of {}", spec_title(&effort));

            publish_files(&effort, &config, SpecStatus::Open, &message).await
        }
    }
}

/// Publishes the Effort's approved Tickets, and links them to its Spec.
pub async fn publish_tickets(effort_id: i64) -> laravel::Result<()> {
    let (effort, project, config) = load(effort_id).await?;
    let tickets = tickets_of(effort.id).await?;

    match config.tracker {
        Tracker::Github => {
            let identity = Identity::of_user(effort.user_id).await?;

            publish_issues(&effort, &identity, &project.path, tickets).await
        }
        Tracker::Local => {
            let message = format!("docs: publish the Tickets of {}", spec_title(&effort));

            publish_files(&effort, &config, SpecStatus::Open, &message).await
        }
    }
}

/// Publishes the Ticket's new state. The Local Tracker commits it on the Effort's branch, where it
/// never conflicts with a Ticket joining, as only Loom writes under the docs folder. A failure is
/// reported, never in the way of the Ticket: the next change publishes every file again.
pub async fn ticket_changed(ticket_id: i64) {
    let published = async {
        let ticket = Ticket::find_or_fail(ticket_id).await?;
        let (effort, _, config) = load(ticket.effort_id).await?;

        if !publishes_files(&effort, &config) || effort.is_over() || !Path::new(&effort.worktree_path).is_dir() {
            return Ok(());
        }

        let message = format!(
            "docs: Ticket {} of {} is {}",
            ticket.position,
            spec_title(&effort),
            ticket.state
        );

        publish_files(&effort, &config, SpecStatus::Open, &message).await
    };

    if let Err(error) = published.await {
        laravel::report(error);
    }
}

/// Marks the Effort's Spec merged on its branch, about to land, so the Base branch receives it
/// that way.
pub async fn merging(effort: &Effort, config: &ProjectConfig) -> laravel::Result<()> {
    if !publishes_files(effort, config) {
        return Ok(());
    }

    let message = format!("docs: {} is merged", spec_title(effort));

    publish_files(effort, config, SpecStatus::Merged, &message).await
}

/// Takes back [`merging`] when the Effort didn't land after all.
pub async fn not_merged(effort: &Effort, config: &ProjectConfig) {
    if !publishes_files(effort, config) {
        return;
    }

    let message = format!("docs: {} is open again", spec_title(effort));

    if let Err(error) = publish_files(effort, config, SpecStatus::Open, &message).await {
        laravel::report(error);
    }
}

/// Marks the Effort's published Spec and Tickets as finished, once it merged.
pub async fn merged(effort: &Effort, identity: &Identity, project: &Project, config: &ProjectConfig) {
    if config.tracker != Tracker::Github {
        return;
    }

    // GitHub closes linked issues only on a merge into the default branch, so Loom closes them
    // itself whatever the Base branch is.
    for issue in issues(effort).await {
        if let Err(error) = github::close_issue(&project.path, identity, issue).await {
            laravel::report(error);
        }
    }

    // The Issue it was started from is settled too. One Ended leaves it open, to start again.
    if let Some(number) = effort.issue_number {
        let comment = format!("Loom merged the Effort \"{}\", which settles this Issue.", effort.title);
        let closed = async {
            github::comment_on_issue(&project.path, identity, number, &comment).await?;
            github::close_issue(&project.path, identity, number).await
        };

        if let Err(error) = closed.await {
            laravel::report(error);
        }
    }
}

/// Marks the Effort's published Spec and Tickets as abandoned. The Local Tracker's files go with
/// the Effort's branch, so they never reach the Base branch.
pub async fn ended(effort: &Effort, identity: &Identity, project: &Project, config: &ProjectConfig) {
    if config.tracker != Tracker::Github {
        return;
    }

    for issue in issues(effort).await {
        if let Err(error) = github::close_issue_not_planned(&project.path, identity, issue).await {
            laravel::report(error);
        }
    }
}

/// Publishes the Map as it now stands, from its approval on. The Local Tracker renders the Map and
/// each of its Decisions in wayfinder's layout and commits them on the Map's branch, so they reach
/// the Base branch with the Map's merge. On GitHub the Map is an issue in that layout, with each
/// Decision a sub-issue linked to its blockers. A failure is reported, never in the way of the Map:
/// the next change publishes everything that is missing again.
pub async fn map_changed(map_id: i64, message: &str) {
    publish_map(map_id, message, MapEvent::Changed).await;
}

/// Publishes the Map once a Decision was resolved. On GitHub its answer is posted on its issue,
/// which closes, as do the issues of the Decisions the resolution ruled out, by their titles.
pub async fn decision_resolved(decision: &Decision, ruled_out: Vec<String>, message: &str) {
    let event = MapEvent::Resolved {
        decision_id: decision.id,
        ruled_out,
    };

    publish_map(decision.map_id, message, event).await;
}

/// Publishes the Map once a Decision was Reopened. On GitHub its issue opens again.
pub async fn decision_reopened(decision: &Decision, message: &str) {
    let event = MapEvent::Reopened {
        decision_id: decision.id,
    };

    publish_map(decision.map_id, message, event).await;
}

/// Closes the Map's issue and those of its Decisions still open, once it is Done or Ended. The
/// Local Tracker's files merged with the Map's documents, or went with its branch.
pub async fn map_over(map_id: i64) {
    let closed = async {
        let map = Map::find_or_fail(map_id).await?;
        let project = Project::find_or_fail(map.project_id).await?;
        let config = super::project_config::load(&project).await;

        if config.tracker != Tracker::Github {
            return Ok(());
        }

        laravel::task::background(async move {
            let _guard = super::maps::issues_lock(map_id).await?;
            // Read again, as it stands once the changes before it reached GitHub.
            let map = Map::find_or_fail(map_id).await?;
            let identity = Identity::of_user(map.user_id).await?;
            let done = map.ended_at.is_none() && map.state == map_state::DONE;
            let open = decisions_of(map_id)
                .await?
                .into_iter()
                .filter(|decision| !decision.is_settled())
                .filter_map(|decision| decision.issue_number);

            for issue in map.issue_number.into_iter().chain(open) {
                let closed = if done && Some(issue) == map.issue_number {
                    github::close_issue(&project.path, &identity, issue).await
                } else {
                    github::close_issue_not_planned(&project.path, &identity, issue).await
                };

                if let Err(error) = closed {
                    laravel::report(error);
                }
            }

            Ok(())
        })
    };

    if let Err(error) = closed.await {
        laravel::report(error);
    }
}

/// Commits the Local Tracker's files on the Map's branch as they read once its documents have
/// landed and it is Done, so the copy that merges into the Base branch says so. GitHub hears of it
/// once the Map is Done.
pub async fn map_landing(map: &Map, message: &str) {
    let published = async {
        let project = Project::find_or_fail(map.project_id).await?;
        let config = super::project_config::load(&project).await;

        if config.tracker != Tracker::Local || !Path::new(&map.worktree_path).is_dir() {
            return Ok(());
        }

        let mut landed = map.clone();
        landed.state = map_state::DONE.to_owned();

        publish_map_files(&landed, &config, message).await
    };

    if let Err(error) = published.await {
        laravel::report(error);
    }
}

/// What happened to a Map, which GitHub hears of on the issues concerned.
enum MapEvent {
    Changed,
    Resolved { decision_id: i64, ruled_out: Vec<String> },
    Reopened { decision_id: i64 },
}

async fn publish_map(map_id: i64, message: &str, event: MapEvent) {
    let published = async {
        let map = Map::find_or_fail(map_id).await?;
        let project = Project::find_or_fail(map.project_id).await?;
        let config = super::project_config::load(&project).await;

        if map.is_over() || map.state == map_state::CHARTING {
            return Ok(());
        }

        match config.tracker {
            Tracker::Local if Path::new(&map.worktree_path).is_dir() => publish_map_files(&map, &config, message).await,
            Tracker::Local => Ok(()),
            // Many `gh` calls, so they run apart from the Map's own work, one change at a time.
            Tracker::Github => laravel::task::background(async move {
                let _guard = super::maps::issues_lock(map_id).await?;

                publish_map_issues(map_id, &project.path, &config, event).await
            }),
        }
    };

    if let Err(error) = published.await {
        laravel::report(error);
    }
}

/// Brings the Map's GitHub issues up to date: opens the Map's issue and any Decision's that is
/// missing, links the new ones to their blockers once each has its number, tells the issues of the
/// event, and rewrites the Map's issue.
async fn publish_map_issues(
    map_id: i64,
    project_path: &str,
    config: &ProjectConfig,
    event: MapEvent,
) -> laravel::Result<()> {
    // Read again: an earlier change may have opened issues since this one was asked for.
    let map = Map::find_or_fail(map_id).await?;

    if map.is_over() {
        return Ok(());
    }

    let identity = &Identity::of_user(map.user_id).await?;
    let map_issue = match map.issue_number {
        Some(issue) => issue,
        None => {
            let body = map_body(&map, &[], |decision| decision.title.clone());
            let issue = github::create_issue(project_path, identity, &map.title, &body).await?;

            update!(Map::query().filter(Map::id.eq(map.id)) { issue_number: issue }).await?;

            issue
        }
    };

    let mut decisions = decisions_of(map.id).await?;
    let mut opened = Vec::new();

    for index in 0..decisions.len() {
        if decisions[index].issue_number.is_some() {
            continue;
        }

        let decision = &decisions[index];
        let body = decision_issue_body(decision, &decisions, map_issue);
        let issue = github::create_issue(project_path, identity, &decision.title, &body).await?;

        update!(Decision::query().filter(Decision::id.eq(decision.id)) { issue_number: issue }).await?;
        decisions[index].issue_number = Some(issue);
        opened.push(index);

        if let Err(error) = github::add_sub_issue(project_path, identity, map_issue, issue).await {
            laravel::report(error);
        }
    }

    // A second pass, once every Decision has its number. The issue bodies already name the
    // blockers, so a repository without dependencies still reads right.
    for index in opened {
        let decision = &decisions[index];
        let blockers = decision.blockers();

        for blocker in decisions
            .iter()
            .filter(|blocker| blockers.contains(&blocker.position))
            .filter_map(|blocker| blocker.issue_number)
        {
            if let Some(issue) = decision.issue_number
                && let Err(error) = github::add_blocker(project_path, identity, issue, blocker).await
            {
                laravel::report(error);
            }
        }
    }

    if let Err(error) = tell_issues(project_path, identity, &decisions, event).await {
        laravel::report(error);
    }

    let body = map_body(&map, &decisions, |decision| {
        match issue_url(config, decision.issue_number) {
            Some(url) => format!("[{}]({url})", decision.title),
            None => decision.title.clone(),
        }
    });

    github::edit_issue_body(project_path, identity, map_issue, &body).await
}

/// Posts a resolution on its Decision's issue and closes it, closes the issues of the Decisions
/// it ruled out, or opens a Reopened Decision's issue again.
async fn tell_issues(
    project_path: &str,
    identity: &Identity,
    decisions: &[Decision],
    event: MapEvent,
) -> laravel::Result<()> {
    let issue_of = |decision_id: i64| {
        decisions
            .iter()
            .find(|decision| decision.id == decision_id)
            .and_then(|decision| Some((decision, decision.issue_number?)))
    };

    match event {
        MapEvent::Changed => Ok(()),
        MapEvent::Reopened { decision_id } => match issue_of(decision_id) {
            Some((_, issue)) => github::reopen_issue(project_path, identity, issue).await,
            None => Ok(()),
        },
        MapEvent::Resolved { decision_id, ruled_out } => {
            if let Some((decision, issue)) = issue_of(decision_id) {
                github::comment_on_issue(project_path, identity, issue, &resolution_comment(decision)).await?;
                github::close_issue(project_path, identity, issue).await?;
            }

            for decision in decisions
                .iter()
                .filter(|decision| decision.is_ruled_out() && ruled_out.contains(&decision.title))
            {
                let Some(issue) = decision.issue_number else {
                    continue;
                };

                github::comment_on_issue(project_path, identity, issue, &ruled_out_comment(decision)).await?;
                github::close_issue_not_planned(project_path, identity, issue).await?;
            }

            Ok(())
        }
    }
}

/// A Decision's issue: the Map it belongs to, its question, and the Decisions blocking it by name.
fn decision_issue_body(decision: &Decision, decisions: &[Decision], map_issue: i64) -> String {
    let blockers = decision.blockers();
    let blocked_by: Vec<String> = decisions
        .iter()
        .filter(|blocker| blockers.contains(&blocker.position))
        .map(|blocker| match blocker.issue_number {
            Some(issue) => format!("{} (#{issue})", blocker.title),
            None => blocker.title.clone(),
        })
        .collect();
    let blocked_by = if blocked_by.is_empty() {
        "None (on the frontier)".to_owned()
    } else {
        bullets(&blocked_by)
    };

    format!(
        "## Parent\n\n#{map_issue}\n\n\
         ## Question\n\n{question}\n\n\
         ## Kind\n\n{kind}, {loop_kind}\n\n\
         ## Blocked by\n\n{blocked_by}",
        question = decision.question.trim(),
        kind = decision.kind,
        loop_kind = if decision.hitl { "HITL" } else { "AFK" },
    )
}

/// The resolution of a Decision, as its issue hears of it: the answer, and where a research note
/// or a Prototype's code went.
fn resolution_comment(decision: &Decision) -> String {
    let mut comment = format!("## Answer\n\n{}", decision.answer.as_deref().unwrap_or_default().trim());

    if let Some(note) = &decision.note_path {
        comment.push_str(&format!("\n\nThe research note is at `{note}`."));
    }

    if let Some(branch) = &decision.prototype_branch {
        comment.push_str(&format!(
            "\n\nThe Prototype's code is on the local branch `{branch}`, which never merges."
        ));
    }

    comment
}

fn ruled_out_comment(decision: &Decision) -> String {
    let how = if decision.state == decision_state::INVALIDATED {
        "Invalidated"
    } else {
        "Ruled out of scope"
    };

    format!(
        "{how} by another Decision's resolution: {}",
        decision.reason.as_deref().unwrap_or_default().trim()
    )
}

/// The folder the Local Tracker publishes the Effort's files in, relative to the repository.
pub fn files_folder(effort: &Effort, config: &ProjectConfig) -> Option<String> {
    (config.tracker == Tracker::Local).then(|| folder(effort, config))
}

/// Where the Local Tracker publishes the Effort's Spec, relative to the repository.
pub fn spec_path(effort: &Effort, config: &ProjectConfig) -> Option<String> {
    (config.tracker == Tracker::Local).then(|| format!("{}/spec.md", folder(effort, config)))
}

/// Where the Local Tracker publishes a Ticket, relative to the repository.
pub fn ticket_path(effort: &Effort, config: &ProjectConfig, ticket: &Ticket) -> Option<String> {
    (config.tracker == Tracker::Local).then(|| format!("{}/tickets/{}", folder(effort, config), file_name(ticket)))
}

/// The web page of an issue the GitHub Tracker opened.
pub fn issue_url(config: &ProjectConfig, issue: Option<i64>) -> Option<String> {
    let repository = config.github_url.as_ref()?;

    Some(format!("{repository}/issues/{}", issue?))
}

async fn load(effort_id: i64) -> laravel::Result<(Effort, Project, ProjectConfig)> {
    let effort = Effort::find_or_fail(effort_id).await?;
    let project = Project::find_or_fail(effort.project_id).await?;
    let config = super::project_config::load(&project).await;

    Ok((effort, project, config))
}

async fn issues(effort: &Effort) -> Vec<i64> {
    let tickets = match tickets_of(effort.id).await {
        Ok(tickets) => tickets,
        Err(error) => {
            laravel::report(error);
            Vec::new()
        }
    };

    effort
        .spec_issue
        .into_iter()
        .chain(tickets.iter().filter_map(|ticket| ticket.issue_number))
        .collect()
}

async fn publish_issues(
    effort: &Effort,
    identity: &Identity,
    project_path: &str,
    tickets: Vec<Ticket>,
) -> laravel::Result<()> {
    let mut issues: HashMap<i64, i64> = HashMap::new();

    for mut ticket in tickets {
        let blockers: Vec<i64> = ticket
            .blockers()
            .iter()
            .filter_map(|position| issues.get(position).copied())
            .collect();
        let issue = github::create_issue(
            project_path,
            identity,
            &ticket.title,
            &issue_body(effort, &ticket, &blockers),
        )
        .await?;

        issues.insert(ticket.position, issue);
        update!(ticket { issue_number: issue }).await?;

        // The issue body already names the parent and the blockers, so a repository without
        // sub-issues or dependencies still reads right.
        if let Some(spec_issue) = effort.spec_issue
            && let Err(error) = github::add_sub_issue(project_path, identity, spec_issue, issue).await
        {
            laravel::report(error);
        }

        for blocker in blockers {
            if let Err(error) = github::add_blocker(project_path, identity, issue, blocker).await {
                laravel::report(error);
            }
        }
    }

    Ok(())
}

fn issue_body(effort: &Effort, ticket: &Ticket, blockers: &[i64]) -> String {
    let parent = effort
        .spec_issue
        .map(|issue| format!("## Parent\n\n#{issue}\n\n"))
        .unwrap_or_default();
    let blocked_by = if blockers.is_empty() {
        "None (can start immediately)".to_owned()
    } else {
        blockers
            .iter()
            .map(|issue| format!("- #{issue}"))
            .collect::<Vec<_>>()
            .join("\n")
    };

    format!(
        "{parent}## What to build\n\n{}\n\n## Acceptance criteria\n\n{}\n\n## Blocked by\n\n{blocked_by}",
        ticket.what_to_build,
        checklist(&ticket.criteria())
    )
}

/// Whether the Effort has Local Tracker files, which it has from the approval of its Spec on.
fn publishes_files(effort: &Effort, config: &ProjectConfig) -> bool {
    config.tracker == Tracker::Local && effort.spec_body.is_some()
}

#[derive(Clone, Copy)]
enum SpecStatus {
    Open,
    Merged,
}

/// Renders every file of the Effort from the database and commits them on its branch.
async fn publish_files(
    effort: &Effort,
    config: &ProjectConfig,
    status: SpecStatus,
    message: &str,
) -> laravel::Result<()> {
    let _guard = super::efforts::worktree_lock(&effort.worktree_path).await?;
    let tickets = tickets_of(effort.id).await?;

    for ticket in &tickets {
        write_ticket(effort, config, ticket).await?;
    }

    write_spec(effort, config, &tickets, status).await?;
    commit(effort.user_id, &effort.worktree_path, &folder(effort, config), message).await
}

#[derive(Serialize)]
struct SpecFront<'a> {
    title: &'a str,
    bump: Option<&'a str>,
    status: &'a str,
    tickets: Vec<String>,
}

#[derive(Serialize)]
struct TicketFront<'a> {
    number: i64,
    title: &'a str,
    status: &'a str,
    size: Option<&'a str>,
    blocked_by: Vec<i64>,
}

async fn write_spec(
    effort: &Effort,
    config: &ProjectConfig,
    tickets: &[Ticket],
    status: SpecStatus,
) -> laravel::Result<()> {
    let front = SpecFront {
        title: spec_title(effort),
        bump: effort.bump.as_deref(),
        status: match status {
            SpecStatus::Open => "open",
            SpecStatus::Merged => "merged",
        },
        tickets: tickets.iter().map(file_name).collect(),
    };
    let body = effort.spec_body.as_deref().unwrap_or_default();

    write(
        &effort.worktree_path,
        &folder(effort, config),
        "spec.md",
        &document(&front, body)?,
    )
    .await
}

async fn write_ticket(effort: &Effort, config: &ProjectConfig, ticket: &Ticket) -> laravel::Result<()> {
    let front = TicketFront {
        number: ticket.position,
        title: &ticket.title,
        status: &ticket.state,
        size: ticket.size.as_deref(),
        blocked_by: ticket.blockers(),
    };
    let mark = if ticket.state == ticket_state::DONE {
        "[x]"
    } else {
        "[ ]"
    };
    let criteria = checklist(&ticket.criteria()).replace("- [ ]", &format!("- {mark}"));
    let body = format!(
        "## What to build\n\n{}\n\n## Acceptance criteria\n\n{criteria}",
        ticket.what_to_build.trim()
    );

    write(
        &effort.worktree_path,
        &folder(effort, config),
        &format!("tickets/{}", file_name(ticket)),
        &document(&front, &body)?,
    )
    .await
}

/// Renders the Map and every Decision from the database and commits them on the Map's branch.
async fn publish_map_files(map: &Map, config: &ProjectConfig, message: &str) -> laravel::Result<()> {
    let _guard = super::efforts::worktree_lock(&map.worktree_path).await?;
    let folder = docs_folder(config, &map.slug);
    let decisions = decisions_of(map.id).await?;

    for decision in &decisions {
        let file = format!("decisions/{}", decision_file(decision));

        write(&map.worktree_path, &folder, &file, &decision_document(decision)?).await?;
    }

    write(&map.worktree_path, &folder, "map.md", &map_document(map, &decisions)?).await?;
    commit(map.user_id, &map.worktree_path, &folder, message).await
}

#[derive(Serialize)]
struct MapFront<'a> {
    title: &'a str,
    status: &'a str,
    decisions: Vec<String>,
}

#[derive(Serialize)]
struct DecisionFront<'a> {
    number: i64,
    title: &'a str,
    kind: &'a str,
    hitl: bool,
    status: &'a str,
    blocked_by: Vec<i64>,
    prototype_branch: Option<&'a str>,
}

/// The Map's file, each Decision linking its own.
fn map_document(map: &Map, decisions: &[Decision]) -> laravel::Result<String> {
    let front = MapFront {
        title: &map.title,
        status: &map.state,
        decisions: decisions.iter().map(decision_file).collect(),
    };
    let body = map_body(map, decisions, |decision| {
        format!("[{}](decisions/{})", decision.title, decision_file(decision))
    });

    document(&front, &body)
}

/// The Map in wayfinder's layout: an index that names each Decision and links it, never restating
/// what the Decision holds.
fn map_body(map: &Map, decisions: &[Decision], link: impl Fn(&Decision) -> String) -> String {
    map_sections(map, decisions, link)
        .iter()
        .map(|(heading, section)| {
            format!(
                "## {heading}

{section}"
            )
        })
        .collect::<Vec<_>>()
        .join(
            "

",
        )
}

/// The Map's sections, in order, each under its heading: where it leads, the Decisions so far by
/// their gist, the Fog, and what is out of scope. `link` names a Decision.
pub(super) fn map_sections(
    map: &Map,
    decisions: &[Decision],
    link: impl Fn(&Decision) -> String,
) -> Vec<(&'static str, String)> {
    let so_far: Vec<String> = decisions
        .iter()
        .filter(|decision| decision.state == decision_state::RESOLVED)
        .map(|decision| format!("{}: {}", link(decision), decision.gist.as_deref().unwrap_or_default()))
        .collect();
    let mut out_of_scope = lines(&map.out_of_scope);
    out_of_scope.extend(
        decisions
            .iter()
            .filter(|decision| decision.is_ruled_out())
            .map(|decision| {
                let invalidated = if decision.state == decision_state::INVALIDATED {
                    " (invalidated)"
                } else {
                    ""
                };

                format!(
                    "{}{invalidated}: {}",
                    link(decision),
                    decision.reason.as_deref().unwrap_or_default()
                )
            }),
    );
    let notes = map
        .notes
        .as_deref()
        .map(str::trim)
        .filter(|notes| !notes.is_empty())
        .unwrap_or("None.");

    vec![
        (
            "Destination",
            map.destination.as_deref().unwrap_or(&map.idea).trim().to_owned(),
        ),
        ("Notes", notes.to_owned()),
        ("Decisions so far", bullets(&so_far)),
        ("Not yet specified", bullets(&lines(&map.fog))),
        ("Out of scope", bullets(&out_of_scope)),
    ]
}

/// A Decision's question, and its answer once it has one. A Reopened Decision keeps its earlier
/// answer in view until it is resolved anew.
fn decision_document(decision: &Decision) -> laravel::Result<String> {
    let front = DecisionFront {
        number: decision.position,
        title: &decision.title,
        kind: &decision.kind,
        hitl: decision.hitl,
        status: &decision.state,
        blocked_by: decision.blockers(),
        prototype_branch: decision.prototype_branch.as_deref(),
    };
    let mut body = format!("## Question\n\n{}", decision.question.trim());

    if let Some(answer) = &decision.answer {
        let heading = if decision.state == decision_state::RESOLVED {
            "Answer"
        } else {
            "Earlier answer"
        };

        body.push_str(&format!("\n\n## {heading}\n\n{}", answer.trim()));
    }

    if decision.is_ruled_out()
        && let Some(reason) = &decision.reason
    {
        body.push_str(&format!("\n\n## Reason\n\n{}", reason.trim()));
    }

    document(&front, &body)
}

fn decision_file(decision: &Decision) -> String {
    numbered(decision.position, &decision.title)
}

fn lines(value: &serde_json::Value) -> Vec<String> {
    serde_json::from_value(value.clone()).unwrap_or_default()
}

pub(super) fn bullets(items: &[String]) -> String {
    if items.is_empty() {
        return "None.".to_owned();
    }

    items
        .iter()
        .map(|item| format!("- {item}"))
        .collect::<Vec<_>>()
        .join("\n")
}

/// A Markdown file with YAML frontmatter.
fn document(front: &impl Serialize, body: &str) -> laravel::Result<String> {
    let yaml = serde_saphyr::to_string(front).map_err(|error| laravel::Error::msg(error.to_string()))?;

    Ok(format!("---\n{}\n---\n\n{}\n", yaml.trim_end(), body.trim()))
}

async fn write(worktree: &str, folder: &str, file: &str, contents: &str) -> laravel::Result<()> {
    let path = Path::new(worktree).join(folder).join(file);

    if let Some(parent) = path.parent() {
        tokio::fs::create_dir_all(parent).await?;
    }

    tokio::fs::write(path, contents).await?;

    Ok(())
}

/// Commits the Tracker files in the folder as the commit of the User whose work they are, leaving
/// anything else in the Worktree alone, staged or not: an agent may be working there. Nothing
/// changed needs no commit. Git refuses while the agent's own git command holds the index, so Loom
/// tries again.
async fn commit(user_id: i64, worktree: &str, folder: &str, message: &str) -> laravel::Result<()> {
    let author = git::Author::of_user(user_id).await?;
    let mut attempts = 0;

    loop {
        match commit_once(&author, worktree, folder, message).await {
            Err(error) if attempts < 10 && error.to_string().contains("index.lock") => {
                attempts += 1;
                tokio::time::sleep(std::time::Duration::from_millis(200)).await;
            }
            committed => return committed,
        }
    }
}

async fn commit_once(author: &git::Author, worktree: &str, folder: &str, message: &str) -> laravel::Result<()> {
    git::output(worktree, &["add", "--", folder]).await?;

    if git::output(worktree, &["diff", "--cached", "--name-only", "--", folder])
        .await?
        .is_empty()
    {
        return Ok(());
    }

    git::output_as(
        author,
        worktree,
        &[
            git::AS_LOOM.as_slice(),
            &[
                "commit",
                "--quiet",
                "--no-verify",
                "--message",
                message,
                "--only",
                "--",
                folder,
            ],
        ]
        .concat(),
    )
    .await?;

    Ok(())
}

fn folder(effort: &Effort, config: &ProjectConfig) -> String {
    docs_folder(config, &effort.slug)
}

fn docs_folder(config: &ProjectConfig, slug: &str) -> String {
    format!("{}/{slug}", config.docs_folder.trim_end_matches(['/', '\\']))
}

fn file_name(ticket: &Ticket) -> String {
    numbered(ticket.position, &ticket.title)
}

fn numbered(position: i64, title: &str) -> String {
    format!("{position:02}-{}.md", slugify(title))
}

fn spec_title(effort: &Effort) -> &str {
    effort.spec_title.as_deref().unwrap_or(&effort.title)
}

#[cfg(test)]
mod tests {
    use laravel::time::Timestamp;
    use serde_json::json;

    use super::*;

    fn map() -> Map {
        Map {
            id: 1,
            user_id: 1,
            project_id: 1,
            title: "Plugins".to_owned(),
            idea: "Let others extend Loom.".to_owned(),
            slug: "plugins-ab12".to_owned(),
            branch: "loom/map-plugins-ab12".to_owned(),
            worktree_path: "map-plugins-ab12".to_owned(),
            state: map_state::WAYFINDING.to_owned(),
            ended_at: None,
            destination: Some("Plugins run inside Loom.".to_owned()),
            notes: None,
            fog: json!(["How plugins are distributed"]),
            out_of_scope: json!([]),
            issue_number: Some(10),
            pr_number: None,
            pr_url: None,
            busy: None,
            error: None,
            fast_forward_failed: None,
            created_at: Timestamp::UNIX_EPOCH,
            updated_at: Timestamp::UNIX_EPOCH,
            __connection: Default::default(),
        }
    }

    fn decision(position: i64, title: &str, blocked_by: &[i64], issue: Option<i64>) -> Decision {
        Decision {
            id: position,
            map_id: 1,
            position,
            title: title.to_owned(),
            question: format!("{title}?"),
            kind: "grilling".to_owned(),
            hitl: true,
            blocked_by: json!(blocked_by),
            state: decision_state::OPEN.to_owned(),
            answer: None,
            gist: None,
            prototype_branch: None,
            note_path: None,
            reason: None,
            session_id: None,
            branch: None,
            worktree_path: None,
            issue_number: issue,
            created_at: Timestamp::UNIX_EPOCH,
            updated_at: Timestamp::UNIX_EPOCH,
            __connection: Default::default(),
        }
    }

    #[test]
    fn a_decisions_issue_names_its_map_and_its_blockers() {
        let api = decision(1, "Plugin API shape", &[], Some(11));
        let manifest = decision(2, "Plugin manifest", &[1], None);
        let decisions = [api, manifest];

        let body = decision_issue_body(&decisions[1], &decisions, 10);

        assert_eq!(
            body,
            "## Parent\n\n#10\n\n## Question\n\nPlugin manifest?\n\n## Kind\n\ngrilling, HITL\n\n\
             ## Blocked by\n\n- Plugin API shape (#11)"
        );
        assert!(
            decision_issue_body(&decisions[0], &decisions, 10).ends_with("## Blocked by\n\nNone (on the frontier)")
        );
    }

    #[test]
    fn the_maps_issue_lists_the_decisions_so_far_by_their_linked_names() {
        let mut api = decision(1, "Plugin API shape", &[], Some(11));
        api.state = decision_state::RESOLVED.to_owned();
        api.gist = Some("Narrow".to_owned());
        let mut sandbox = decision(2, "Sandboxing", &[], Some(12));
        sandbox.state = decision_state::OUT_OF_SCOPE.to_owned();
        sandbox.reason = Some("Plugins are trusted".to_owned());
        let open = decision(3, "Plugin manifest", &[1], Some(13));

        let body = map_body(&map(), &[api, sandbox, open], |decision| {
            format!(
                "[{}](https://github.com/acme/widgets/issues/{})",
                decision.title,
                decision.issue_number.unwrap()
            )
        });

        assert_eq!(
            body,
            "## Destination\n\nPlugins run inside Loom.\n\n\
             ## Notes\n\nNone.\n\n\
             ## Decisions so far\n\n- [Plugin API shape](https://github.com/acme/widgets/issues/11): Narrow\n\n\
             ## Not yet specified\n\n- How plugins are distributed\n\n\
             ## Out of scope\n\n- [Sandboxing](https://github.com/acme/widgets/issues/12): Plugins are trusted"
        );
    }

    #[test]
    fn a_resolution_is_posted_with_where_its_note_or_prototype_went() {
        let mut research = decision(1, "Prior art", &[], Some(11));
        research.answer = Some("Others use WASM.\n".to_owned());
        research.note_path = Some("docs/research/prior-art.md".to_owned());
        let mut prototype = decision(2, "Plugin UI", &[], Some(12));
        prototype.answer = Some("A side panel works.".to_owned());
        prototype.prototype_branch = Some("prototype/plugins-ab12-plugin-ui".to_owned());

        assert_eq!(
            resolution_comment(&research),
            "## Answer\n\nOthers use WASM.\n\nThe research note is at `docs/research/prior-art.md`."
        );
        assert_eq!(
            resolution_comment(&prototype),
            "## Answer\n\nA side panel works.\n\n\
             The Prototype's code is on the local branch `prototype/plugins-ab12-plugin-ui`, which never merges."
        );
    }

    #[test]
    fn a_ruled_out_decision_says_why_on_its_issue() {
        let mut sandbox = decision(1, "Sandboxing", &[], Some(11));
        sandbox.state = decision_state::INVALIDATED.to_owned();
        sandbox.reason = Some("Plugins are trusted.".to_owned());

        assert_eq!(
            ruled_out_comment(&sandbox),
            "Invalidated by another Decision's resolution: Plugins are trusted."
        );
    }
}
