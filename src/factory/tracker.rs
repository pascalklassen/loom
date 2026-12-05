//! Where Loom publishes an Effort's Spec and Tickets: GitHub issues, or Markdown files the Local
//! Tracker renders from the database and commits on the Effort's branch. The Stages publish only
//! through here, so another Tracker is added here alone.

use std::collections::HashMap;
use std::path::Path;

use laravel::model::update;
use serde::Serialize;

use super::efforts::{checklist, slugify, tickets_of};
use super::project_config::{ProjectConfig, Tracker};
use super::{git, github};
use crate::models::ticket::state as ticket_state;
use crate::models::{Effort, Project, Ticket};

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
    commit(effort, config, message).await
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

    write(effort, config, "spec.md", &document(&front, body)?).await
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
        effort,
        config,
        &format!("tickets/{}", file_name(ticket)),
        &document(&front, &body)?,
    )
    .await
}

/// A Markdown file with YAML frontmatter.
fn document(front: &impl Serialize, body: &str) -> laravel::Result<String> {
    let yaml = serde_saphyr::to_string(front).map_err(|error| laravel::Error::msg(error.to_string()))?;

    Ok(format!("---\n{}\n---\n\n{}\n", yaml.trim_end(), body.trim()))
}

async fn write(effort: &Effort, config: &ProjectConfig, file: &str, contents: &str) -> laravel::Result<()> {
    let path = Path::new(&effort.worktree_path).join(folder(effort, config)).join(file);

    if let Some(parent) = path.parent() {
        tokio::fs::create_dir_all(parent).await?;
    }

    tokio::fs::write(path, contents).await?;

    Ok(())
}

/// Commits the Effort's Tracker files on its branch as Loom's own commit, leaving anything else in
/// its Worktree alone, staged or not: a Ticket's agent may be working there. Nothing changed needs
/// no commit. Git refuses while the agent's own git command holds the index, so Loom tries again.
async fn commit(effort: &Effort, config: &ProjectConfig, message: &str) -> laravel::Result<()> {
    let mut attempts = 0;

    loop {
        match commit_once(effort, config, message).await {
            Err(error) if attempts < 10 && error.to_string().contains("index.lock") => {
                attempts += 1;
                tokio::time::sleep(std::time::Duration::from_millis(200)).await;
            }
            committed => return committed,
        }
    }
}

async fn commit_once(effort: &Effort, config: &ProjectConfig, message: &str) -> laravel::Result<()> {
    let folder = folder(effort, config);
    let worktree = effort.worktree_path.as_str();

    git::output(worktree, &["add", "--", &folder]).await?;

    if git::output(worktree, &["diff", "--cached", "--name-only", "--", &folder])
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
                &folder,
            ],
        ]
        .concat(),
    )
    .await?;

    Ok(())
}

fn folder(effort: &Effort, config: &ProjectConfig) -> String {
    format!("{}/{}", config.docs_folder.trim_end_matches(['/', '\\']), effort.slug)
}

fn file_name(ticket: &Ticket) -> String {
    format!("{:02}-{}.md", ticket.position, slugify(&ticket.title))
}

fn spec_title(effort: &Effort) -> &str {
    effort.spec_title.as_deref().unwrap_or(&effort.title)
}
