//! Where Loom publishes an Effort's Spec and Tickets, and a Map with its Decisions: GitHub issues,
//! or Markdown files the Local Tracker renders from the database and commits on the Effort's or the
//! Map's branch. The Stages and Maps publish only through here, so another Tracker is added here
//! alone.

use std::collections::HashMap;
use std::path::Path;

use laravel::model::update;
use serde::Serialize;

use super::efforts::{checklist, slugify, tickets_of};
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
            let issue = github::create_issue(&project.path, &title, &body).await?;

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
        Tracker::Github => publish_issues(&effort, &project.path, tickets).await,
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
pub async fn merged(effort: &Effort, project: &Project, config: &ProjectConfig) {
    if config.tracker != Tracker::Github {
        return;
    }

    // GitHub closes linked issues only on a merge into the default branch, so Loom closes them
    // itself whatever the Base branch is.
    for issue in issues(effort).await {
        if let Err(error) = github::close_issue(&project.path, issue).await {
            laravel::report(error);
        }
    }
}

/// Marks the Effort's published Spec and Tickets as abandoned. The Local Tracker's files go with
/// the Effort's branch, so they never reach the Base branch.
pub async fn ended(effort: &Effort, project: &Project, config: &ProjectConfig) {
    if config.tracker != Tracker::Github {
        return;
    }

    for issue in issues(effort).await {
        if let Err(error) = github::close_issue_not_planned(&project.path, issue).await {
            laravel::report(error);
        }
    }
}

/// Publishes the Map as it now stands, from its approval on. The Local Tracker renders the Map and
/// each of its Decisions in wayfinder's layout and commits them on the Map's branch, so they reach
/// the Base branch with the Map's merge. A failure is reported, never in the way of the Map: the
/// next change publishes every file again.
pub async fn map_changed(map_id: i64, message: &str) {
    let published = async {
        let map = Map::find_or_fail(map_id).await?;
        let project = Project::find_or_fail(map.project_id).await?;
        let config = super::project_config::load(&project).await;

        if config.tracker != Tracker::Local
            || map.is_over()
            || map.state == map_state::CHARTING
            || !Path::new(&map.worktree_path).is_dir()
        {
            return Ok(());
        }

        publish_map_files(&map, &config, message).await
    };

    if let Err(error) = published.await {
        laravel::report(error);
    }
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

async fn publish_issues(effort: &Effort, project_path: &str, tickets: Vec<Ticket>) -> laravel::Result<()> {
    let mut issues: HashMap<i64, i64> = HashMap::new();

    for mut ticket in tickets {
        let blockers: Vec<i64> = ticket
            .blockers()
            .iter()
            .filter_map(|position| issues.get(position).copied())
            .collect();
        let issue = github::create_issue(project_path, &ticket.title, &issue_body(effort, &ticket, &blockers)).await?;

        issues.insert(ticket.position, issue);
        update!(ticket { issue_number: issue }).await?;

        // The issue body already names the parent and the blockers, so a repository without
        // sub-issues or dependencies still reads right.
        if let Some(spec_issue) = effort.spec_issue
            && let Err(error) = github::add_sub_issue(project_path, spec_issue, issue).await
        {
            laravel::report(error);
        }

        for blocker in blockers {
            if let Err(error) = github::add_blocker(project_path, issue, blocker).await {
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
    commit(&effort.worktree_path, &folder(effort, config), message).await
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
    commit(&map.worktree_path, &folder, message).await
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

/// The Map in wayfinder's layout: an index that names each Decision and links its file, never
/// restating what the Decision holds.
fn map_document(map: &Map, decisions: &[Decision]) -> laravel::Result<String> {
    let link = |decision: &Decision| format!("[{}](decisions/{})", decision.title, decision_file(decision));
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

    let front = MapFront {
        title: &map.title,
        status: &map.state,
        decisions: decisions.iter().map(decision_file).collect(),
    };
    let body = format!(
        "## Destination\n\n{destination}\n\n\
         ## Notes\n\n{notes}\n\n\
         ## Decisions so far\n\n{so_far}\n\n\
         ## Not yet specified\n\n{fog}\n\n\
         ## Out of scope\n\n{out_of_scope}",
        destination = map.destination.as_deref().unwrap_or(&map.idea).trim(),
        notes = map
            .notes
            .as_deref()
            .map(str::trim)
            .filter(|notes| !notes.is_empty())
            .unwrap_or("None."),
        so_far = bullets(&so_far),
        fog = bullets(&lines(&map.fog)),
        out_of_scope = bullets(&out_of_scope),
    );

    document(&front, &body)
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

fn bullets(items: &[String]) -> String {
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

/// Commits the Tracker files in the folder as Loom's own commit, leaving anything else in the
/// Worktree alone, staged or not: an agent may be working there. Nothing changed needs no commit.
/// Git refuses while the agent's own git command holds the index, so Loom tries again.
async fn commit(worktree: &str, folder: &str, message: &str) -> laravel::Result<()> {
    let mut attempts = 0;

    loop {
        match commit_once(worktree, folder, message).await {
            Err(error) if attempts < 10 && error.to_string().contains("index.lock") => {
                attempts += 1;
                tokio::time::sleep(std::time::Duration::from_millis(200)).await;
            }
            committed => return committed,
        }
    }
}

async fn commit_once(worktree: &str, folder: &str, message: &str) -> laravel::Result<()> {
    git::output(worktree, &["add", "--", folder]).await?;

    if git::output(worktree, &["diff", "--cached", "--name-only", "--", folder])
        .await?
        .is_empty()
    {
        return Ok(());
    }

    git::output(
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
