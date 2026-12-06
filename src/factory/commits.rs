//! A Chat's Commit and Pull (ADR 0008): Loom records the files the user ticked in the Project's
//! own git or SVN with a message the user approved, publishes them, and when the remote moved
//! ahead, brings the working copy level with it. A cheap one-off Claude Code call drafts the message.

use laravel::model::update;
use serde::Serialize;
use serde_json::{Value, json};

use super::github::Identity;
use super::project_config::{self, CommitSetup};
use super::working_copy::{Entry, GitCopy, Pulled, Status, Unpublished, Vcs, WorkingCopy};
use super::{checkout, git};
use crate::claude::{Block, Claude, Incoming, Output, Role, protocol};
use crate::models::session::{kind, state};
use crate::models::{ChangedFile, Profile, Project, Session, TranscriptEvent};
use crate::sessions::{NewSession, SessionHub};

/// The model that drafts a Commit's message when the Project names none.
pub const DEFAULT_MODEL: &str = "haiku";

/// How much of the diff the drafter reads.
const DIFF_LIMIT: usize = 30_000;

/// How much of the Chat's exchange since its last Commit the drafter reads, from the end.
const EXCHANGE_LIMIT: usize = 12_000;

/// Files whose diff the drafter does without first when the diff is too long.
const LOCKFILES: [&str; 10] = [
    "Cargo.lock",
    "package-lock.json",
    "yarn.lock",
    "pnpm-lock.yaml",
    "bun.lockb",
    "composer.lock",
    "Gemfile.lock",
    "poetry.lock",
    "go.sum",
    "uv.lock",
];

/// One file the Commit dialog offers, ticked when it is the Chat's own work.
#[derive(Debug, Serialize)]
pub struct Offered {
    pub path: String,
    pub from: Option<String>,
    pub status: Status,
    pub ticked: bool,
}

/// What the user approved in the Commit dialog.
pub struct Approved<'a> {
    pub paths: &'a [String],
    pub message: &'a str,
    /// Whether git pushes the commit too; SVN publishes with every commit.
    pub push: bool,
}

/// The Chat's Project and its working copy.
struct Target {
    project: Project,
    working_copy: WorkingCopy,
    _changing: checkout::Changing,
}

/// Where the Chat's Project stands for the Chat page: its version control, why a Commit can't
/// happen now, and what a failed publish left to do.
pub async fn summary(session: &Session) -> laravel::Result<Value> {
    if session.kind != kind::CHAT {
        return Ok(Value::Null);
    }

    let Some(project) = project_of(session).await? else {
        return Ok(Value::Null);
    };
    let working_copy = WorkingCopy::of(&project.path);
    let refused = match &working_copy {
        None => Some(no_version_control()),
        Some(_) if busy(session) => Some(busy_reason()),
        Some(working_copy) => working_copy.refused().await,
    };

    Ok(json!({
        "vcs": working_copy.as_ref().map(WorkingCopy::vcs),
        "refused": refused,
        "unpublished": session.unpublished,
        "behind": session.unpublished_behind,
    }))
}

/// What the Commit dialog offers: every changed or untracked file, with the Chat's own ticked.
pub async fn offered(session: &Session) -> laravel::Result<Value> {
    let target = target(session).await?;
    ensure_committable(&target).await?;

    let changed: Vec<String> = ChangedFile::query()
        .filter(ChangedFile::session_id.eq(session.id))
        .get()
        .await?
        .into_iter()
        .map(|file| file.path)
        .collect();
    let chats_own = |path: &str| {
        changed
            .iter()
            .any(|changed| changed == path || changed.starts_with(&format!("{}/", path.trim_end_matches('/'))))
    };

    let files: Vec<Offered> = target
        .working_copy
        .entries()
        .await?
        .into_iter()
        .map(|entry| Offered {
            ticked: chats_own(&entry.path) || entry.from.as_deref().is_some_and(chats_own),
            path: entry.path,
            from: entry.from,
            status: entry.status,
        })
        .collect();

    Ok(json!({
        "vcs": target.working_copy.vcs(),
        "branch": target.working_copy.branch().await,
        "files": files,
    }))
}

/// Has a cheap one-off Claude Code call draft the message for the ticked files, from the Project's
/// commit style, its recent history and what the Chat said since its last Commit.
pub async fn draft(session: &Session, paths: &[String]) -> laravel::Result<String> {
    let target = target(session).await?;
    ensure_committable(&target).await?;

    let working_copy = &target.working_copy;
    let entries = ticked(working_copy, paths).await?;
    let setup = effective_setup(&target.project).await;

    let prompt = drafting_prompt(&Drafting {
        style: setup.style.as_deref(),
        branch: working_copy.branch().await,
        subjects: working_copy.recent_subjects(10).await,
        exchange: exchange_since_last_commit(session.id).await?,
        diffs: working_copy.diffs(&entries).await,
        entries: &entries,
    });
    let model = setup.model.as_deref().unwrap_or(DEFAULT_MODEL);

    ask_claude(session.profile_id, model, &prompt).await
}

/// Commits the ticked files with the message and, in git when asked, pushes them. What happened
/// goes into the Chat's Transcript as a Notice; a publish that failed stays on the Chat until a
/// later one succeeds.
pub async fn commit(hub: &SessionHub, session: &Session, approved: &Approved<'_>) -> laravel::Result<Value> {
    let target = target(session).await?;
    ensure_committable(&target).await?;

    let working_copy = &target.working_copy;
    let entries = ticked(working_copy, approved.paths).await?;

    if entries.is_empty() {
        laravel::abort!(422, "Tick at least one file that is still uncommitted.");
    }

    let message = approved.message.trim();
    let subject = message.lines().next().unwrap_or_default().trim().to_owned();
    let author = git::Author::of_user(session.user_id).await?;
    let revision = match working_copy.commit(&author, &entries, message).await {
        Ok(revision) => revision,
        // Only a refused publish is kept: a commit that failed outright left nothing to push.
        Err(unpublished) => {
            let error = unpublished.error.clone();
            if unpublished.behind {
                record_unpublished(hub, session, Some(unpublished)).await?;
            }

            return Ok(json!({ "revision": null, "error": error }));
        }
    };

    let (text, level, failed) = match working_copy {
        WorkingCopy::Svn(_) => (format!("Committed {revision} “{subject}” to SVN."), "info", None),
        WorkingCopy::Git(_) if !approved.push => (
            format!("Committed {revision} “{subject}” without pushing it."),
            "info",
            None,
        ),
        WorkingCopy::Git(git) => match git.push(&Identity::of_user(session.user_id).await?).await {
            Ok(remote) => (
                format!("Committed {revision} “{subject}” and pushed it to {remote}."),
                "info",
                None,
            ),
            Err(unpublished) => (
                format!(
                    "Committed {revision} “{subject}”, but couldn't push it: {}",
                    first_line(&unpublished.error)
                ),
                "warning",
                Some(unpublished),
            ),
        },
    };

    let error = failed.as_ref().map(|failed| failed.error.clone());
    hub.append(
        session.id,
        "notice",
        json!({ "text": text, "level": level, "commit": revision }),
    )
    .await?;

    // A commit kept local leaves an earlier one that couldn't be pushed still waiting.
    if matches!(working_copy, WorkingCopy::Svn(_)) || approved.push {
        record_unpublished(hub, session, failed).await?;
    }

    Ok(json!({ "revision": revision, "error": error }))
}

/// Pushes what an earlier Commit couldn't.
pub async fn retry_push(hub: &SessionHub, session: &Session) -> laravel::Result<()> {
    let target = target(session).await?;

    let WorkingCopy::Git(git) = &target.working_copy else {
        laravel::abort!(409, "Only git pushes; in SVN, commit again.");
    };

    push_and_tell(hub, session, git, "Pushed").await
}

/// Brings the working copy level with its remote after a publish the remote refused, then in git
/// pushes again. Conflicts go to the Chat to resolve.
pub async fn pull(hub: &SessionHub, session: &Session) -> laravel::Result<()> {
    if !session.unpublished_behind {
        laravel::abort!(
            409,
            "Loom pulls only after the remote refused the Chat's work for being behind."
        );
    }

    let target = target(session).await?;
    let working_copy = &target.working_copy;
    let pulled = match working_copy.pull(&Identity::of_user(session.user_id).await?).await {
        Ok(pulled) => pulled,
        Err(error) => laravel::abort!(409, "The pull failed: {}", first_line(&error)),
    };

    match (pulled, working_copy) {
        (Pulled::Clean, WorkingCopy::Git(git)) => push_and_tell(hub, session, git, "Pulled, and pushed").await,
        (Pulled::Clean, WorkingCopy::Svn(_)) => {
            hub.notice(
                session.id,
                "Pulled the latest revision. Commit again to publish the Chat's work.",
                "info",
            )
            .await?;

            record_unpublished(hub, session, None).await
        }
        (Pulled::Conflicts(files), _) => {
            let (left, task) = conflict_task(working_copy.vcs(), &files);
            hand_to_a_chat(hub, session, &target.project, &files, Some(left), &task).await
        }
        // The rebase went through, so the Chat's work can go out while the user's own edits wait.
        (Pulled::StashConflicts(files), _) => {
            if let WorkingCopy::Git(git) = working_copy {
                push_and_tell(hub, session, git, "Pulled, and pushed").await?;
            }

            let task = stash_conflict_task(&files);
            hand_to_a_chat(hub, session, &target.project, &files, None, &task).await
        }
    }
}

async fn push_and_tell(hub: &SessionHub, session: &Session, git: &GitCopy, done: &str) -> laravel::Result<()> {
    match git.push(&Identity::of_user(session.user_id).await?).await {
        Ok(remote) => {
            hub.notice(session.id, &format!("{done} to {remote}."), "info").await?;

            record_unpublished(hub, session, None).await
        }
        Err(unpublished) => {
            let error = unpublished.error.clone();
            record_unpublished(hub, session, Some(unpublished)).await?;

            laravel::abort!(409, "The push failed: {}", first_line(&error))
        }
    }
}

/// What is left to publish after a Pull stopped on conflicts, and what Claude Code is asked to do.
fn conflict_task(vcs: Vcs, files: &[String]) -> (Unpublished, String) {
    let resolve = resolve_task(vcs, files);

    match vcs {
        Vcs::Git => (
            Unpublished {
                error:
                    "The pull stopped on conflicts. Once they are resolved and the rebase is finished, retry the push."
                        .to_owned(),
                behind: false,
            },
            format!("{resolve} Don't push: Loom publishes the work once you're done."),
        ),
        Vcs::Svn => (
            Unpublished {
                error: "The pull left conflicts. Once they are resolved, commit again.".to_owned(),
                behind: false,
            },
            format!("{resolve} Don't commit: Loom commits the work once you're done."),
        ),
    }
}

/// How Claude Code resolves the conflicts a Pull stopped on.
pub(super) fn resolve_task(vcs: Vcs, files: &[String]) -> String {
    let listed = files.join(", ");

    match vcs {
        Vcs::Git => format!(
            "Loom pulled the remote's new commits by rebasing this branch onto them, and the rebase stopped on \
             conflicts in: {listed}. Resolve the conflicts, keeping both sides' intent, then finish the rebase with \
             `GIT_EDITOR=true git rebase --continue`."
        ),
        Vcs::Svn => format!(
            "Loom ran `svn update`, which left conflicts in: {listed}. Resolve them, keeping both sides' intent, and \
             mark each one resolved with `svn resolve --accept working <path>`."
        ),
    }
}

/// How Claude Code brings back the user's edits a Pull stashed, which conflicted coming back.
pub(super) fn stash_conflict_task(files: &[String]) -> String {
    format!(
        "Loom rebased this branch onto the remote's new commits. Uncommitted edits it stashed for the rebase \
         conflicted when they came back, in: {}. git still keeps them in the stash. Resolve the conflict markers in \
         those files, keeping both sides' intent, run `git restore --staged` on them, and once they are right, drop \
         the stash with `git stash drop`. Don't commit or push.",
        files.join(", ")
    )
}

/// Asks the Chat to resolve conflicts a Pull left. An Ended Chat can't be asked, so a new Chat in
/// the Project is started for it, and what is left to publish moves there.
async fn hand_to_a_chat(
    hub: &SessionHub,
    session: &Session,
    project: &Project,
    files: &[String],
    left: Option<Unpublished>,
    task: &str,
) -> laravel::Result<()> {
    let listed = files.join(", ");

    if session.state != state::ENDED {
        if left.is_some() {
            record_unpublished(hub, session, left).await?;
        }
        hub.notice(
            session.id,
            &format!("Pulling left conflicts in {listed}. Claude Code is resolving them."),
            "warning",
        )
        .await?;

        return hub.send(session.id, task).await;
    }

    let resolver = start_resolver(hub, session.user_id, project, files, Some(session)).await?;

    if left.is_some() {
        record_unpublished(hub, session, None).await?;
        record_unpublished(hub, &resolver, left).await?;
    }
    hub.notice(
        session.id,
        &format!(
            "Pulling left conflicts in {listed}. This Chat has ended, so Loom started Chat {} to resolve them.",
            resolver.id
        ),
        "warning",
    )
    .await?;

    hub.send(resolver.id, task).await
}

/// Starts a new Chat in the Project to resolve the conflicts a Pull left in the files, set up as
/// the Chat it takes over from, if any. The caller sends it its task.
pub(super) async fn start_resolver(
    hub: &SessionHub,
    user_id: i64,
    project: &Project,
    files: &[String],
    taking_over: Option<&Session>,
) -> laravel::Result<Session> {
    hub.create(NewSession {
        user_id,
        project_id: Some(project.id),
        effort_id: None,
        ticket_id: None,
        map_id: None,
        decision_id: None,
        kind: kind::CHAT,
        title: format!("Resolve the conflicts in {}", files.join(", "))
            .chars()
            .take(80)
            .collect(),
        cwd: project.path.clone(),
        permission_mode: taking_over.map_or_else(|| "default".to_owned(), |session| session.permission_mode.clone()),
        model: taking_over.and_then(|session| session.model.clone()),
        reasoning_level: taking_over.and_then(|session| session.reasoning_level.clone()),
    })
    .await
}

/// Keeps why the Chat's work isn't published yet on the Chat, or forgets it once it is.
async fn record_unpublished(
    hub: &SessionHub,
    session: &Session,
    unpublished: Option<Unpublished>,
) -> laravel::Result<()> {
    let (error, behind) = match unpublished {
        Some(unpublished) => (Some(unpublished.error), unpublished.behind),
        None => (None, false),
    };

    update!(Session::query().filter(Session::id.eq(session.id)) {
        unpublished: error,
        unpublished_behind: behind,
    })
    .await?;
    hub.changed("sessions", session.id, session.user_id);

    Ok(())
}

/// The commit style and drafting model in effect: this machine's own for the Project, over what
/// its `.loom/config.yaml` declares.
pub async fn effective_setup(project: &Project) -> CommitSetup {
    let declared = project_config::load(project).await.commit;
    let own = |value: &Option<String>| value.clone().filter(|value| !value.trim().is_empty());

    CommitSetup {
        style: own(&project.commit_style).or(declared.style),
        model: own(&project.commit_model).or(declared.model),
    }
}

/// The Chat's Project and its working copy, once nothing rules out acting on them now.
async fn target(session: &Session) -> laravel::Result<Target> {
    if session.kind != kind::CHAT {
        laravel::abort!(
            409,
            "Only a Chat's work is committed this way; an Effort merges through its Stages."
        );
    }

    let Some(project) = project_of(session).await? else {
        laravel::abort!(
            409,
            "This Chat belongs to no Project, so there is nothing to commit to."
        );
    };

    if busy(session) {
        laravel::abort!(409, "{}", busy_reason());
    }

    let Some(working_copy) = WorkingCopy::of(&project.path) else {
        laravel::abort!(409, "{}", no_version_control());
    };

    Ok(Target {
        _changing: checkout::changing(&project.path),
        project,
        working_copy,
    })
}

/// Refuses a Commit the working copy can't take now, such as one mid-rebase.
async fn ensure_committable(target: &Target) -> laravel::Result<()> {
    if let Some(refused) = target.working_copy.refused().await {
        laravel::abort!(409, "{refused}");
    }

    Ok(())
}

async fn project_of(session: &Session) -> laravel::Result<Option<Project>> {
    match session.project_id {
        Some(project_id) => Project::find(project_id).await,
        None => Ok(None),
    }
}

/// Claude Code is mid-turn, so files are still changing under a Commit.
fn busy(session: &Session) -> bool {
    session.state == state::WORKING || session.state == state::NEEDS_YOU
}

fn busy_reason() -> String {
    "Claude Code is still working in this Chat. Commit once its turn is over.".to_owned()
}

fn no_version_control() -> String {
    "This Project's folder is under neither git nor SVN, so there is nothing to commit to.".to_owned()
}

/// The entries the user ticked, as the working copy lists them now.
async fn ticked(working_copy: &WorkingCopy, paths: &[String]) -> laravel::Result<Vec<Entry>> {
    Ok(working_copy
        .entries()
        .await?
        .into_iter()
        .filter(|entry| entry.status != Status::Conflicted && paths.contains(&entry.path))
        .collect())
}

/// What the user and Claude Code said since the Chat's last Commit, without tool calls; the end
/// of it when it is long.
async fn exchange_since_last_commit(session_id: i64) -> laravel::Result<String> {
    let events = TranscriptEvent::query()
        .filter(TranscriptEvent::session_id.eq(session_id))
        .order_by(TranscriptEvent::seq.asc())
        .get()
        .await?;
    let since = events
        .iter()
        .rposition(|event| event.kind == "notice" && !event.data["commit"].is_null())
        .map_or(0, |at| at + 1);

    let exchange: String = events[since..]
        .iter()
        .filter_map(|event| {
            let speaker = match event.kind.as_str() {
                "user" => "User",
                "assistant_text" => "Claude Code",
                _ => return None,
            };

            Some(format!("{speaker}: {}\n\n", event.data["text"].as_str()?.trim()))
        })
        .collect();

    Ok(tail(&exchange, EXCHANGE_LIMIT).to_owned())
}

struct Drafting<'a> {
    style: Option<&'a str>,
    branch: Option<String>,
    subjects: Vec<String>,
    exchange: String,
    diffs: Vec<(String, String)>,
    entries: &'a [Entry],
}

/// What the drafter is asked. Starts with a line the tests' stand-in for Claude Code knows.
fn drafting_prompt(drafting: &Drafting) -> String {
    let mut prompt = String::from(
        "Write the commit message for the change below. Reply with the commit message alone: no preamble, no \
         code fences, no quotes around it.\n\n",
    );

    match drafting.style {
        Some(style) => prompt.push_str(&format!("Follow this commit style:\n{}\n\n", style.trim())),
        None => prompt.push_str("Follow the style of the recent commits below.\n\n"),
    }

    if let Some(branch) = &drafting.branch {
        prompt.push_str(&format!("Branch: {branch}\n\n"));
    }

    if !drafting.subjects.is_empty() {
        prompt.push_str("Recent commits, newest first, for their style only. Don't copy them:\n");
        for subject in &drafting.subjects {
            prompt.push_str(&format!("- {subject}\n"));
        }
        prompt.push('\n');
    }

    if !drafting.exchange.trim().is_empty() {
        prompt.push_str(&format!(
            "The conversation that made the change, which tells why it was made:\n<conversation>\n{}</conversation>\n\n",
            drafting.exchange
        ));
    }

    prompt.push_str("Files:\n");
    for entry in drafting.entries {
        let diff = drafting
            .diffs
            .iter()
            .find(|(path, _)| *path == entry.path)
            .map_or("", |(_, diff)| diff.as_str());
        let (added, removed) = line_counts(diff);
        let from = entry
            .from
            .as_deref()
            .map(|from| format!(" (from {from})"))
            .unwrap_or_default();

        prompt.push_str(&format!(
            "- {} {}{from}, +{added} -{removed}\n",
            entry.status.name(),
            entry.path
        ));
    }

    prompt.push_str(&format!("\nDiff:\n{}", limited_diff(&drafting.diffs)));

    prompt
}

/// The files' diffs up to the limit, lockfiles last so they are the first left out.
fn limited_diff(diffs: &[(String, String)]) -> String {
    let lockfile = |path: &str| LOCKFILES.contains(&path.rsplit('/').next().unwrap_or(path));
    let mut ordered: Vec<&(String, String)> = diffs.iter().collect();
    ordered.sort_by_key(|(path, _)| lockfile(path));

    let mut limited = String::new();

    for (_, diff) in ordered {
        let room = DIFF_LIMIT.saturating_sub(limited.len());

        if diff.len() <= room {
            limited.push_str(diff);
            continue;
        }

        limited.push_str(head(diff, room));
        limited.push_str("\n[The rest of the diff is left out.]\n");
        break;
    }

    limited
}

/// The lines a file's diff adds and removes, leaving out its `+++` and `---` header.
fn line_counts(diff: &str) -> (u64, u64) {
    git::line_counts(
        diff.lines()
            .filter(|line| !line.starts_with("+++") && !line.starts_with("---")),
    )
}

/// At most the first `limit` bytes of the text, ending on a character boundary.
fn head(text: &str, limit: usize) -> &str {
    let mut end = limit.min(text.len());
    while !text.is_char_boundary(end) {
        end -= 1;
    }

    &text[..end]
}

/// At most the last `limit` bytes of the text, starting on a character boundary.
fn tail(text: &str, limit: usize) -> &str {
    let mut start = text.len().saturating_sub(limit);
    while !text.is_char_boundary(start) {
        start += 1;
    }

    &text[start..]
}

pub(super) fn first_line(text: &str) -> &str {
    text.lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .unwrap_or_default()
}

/// Asks Claude Code one question under the Profile, on the model, without tools or a conversation
/// to keep, and returns its answer.
async fn ask_claude(profile_id: Option<i64>, model: &str, prompt: &str) -> laravel::Result<String> {
    let config_dir = match profile_id {
        Some(profile_id) => Profile::find(profile_id)
            .await?
            .map(|profile| profile.config_dir.into()),
        None => None,
    };
    let mut launch = crate::sessions::probe_launch(config_dir).await?;
    launch.model = Some(model.to_owned());
    launch.plugin_dir = None;
    launch.one_off = true;

    let (claude, mut output) = Claude::start(&launch)
        .map_err(|error| laravel::Error::msg(format!("Loom couldn't start Claude Code: {error}")))?;

    claude.send(&protocol::initialize("loom-initialize"));
    claude.send(&protocol::user_message(prompt));

    let answer = tokio::time::timeout(std::time::Duration::from_secs(120), async {
        let mut answer = String::new();

        while let Some(message) = output.recv().await {
            let message = match message {
                Output::Message(message) => message,
                Output::Exited { stderr, .. } => {
                    return Err(format!(
                        "Claude Code stopped before it answered. {}",
                        first_line(&stderr)
                    ));
                }
            };

            match protocol::parse(&message) {
                Incoming::Blocks {
                    role: Role::Assistant,
                    parent_tool_use_id: None,
                    blocks,
                    ..
                } => {
                    for block in blocks {
                        if let Block::Text(text) = block {
                            answer = text;
                        }
                    }
                }
                Incoming::PermissionRequest { request_id, .. } => {
                    claude.send(&protocol::deny(&request_id, "Only write the commit message."));
                }
                Incoming::Result { is_error, errors, .. } => {
                    return if is_error || answer.trim().is_empty() {
                        Err(format!("Claude Code couldn't draft a message. {}", errors.join(" ")))
                    } else {
                        Ok(answer)
                    };
                }
                _ => {}
            }
        }

        Err("Claude Code stopped before it answered.".to_owned())
    })
    .await;

    claude.kill();

    match answer {
        Ok(Ok(answer)) => Ok(unfenced(&answer)),
        Ok(Err(error)) => laravel::abort!(502, "{}", error.trim()),
        Err(_) => laravel::abort!(504, "Claude Code took too long to draft a message."),
    }
}

/// The message without a code fence around it, which small models add despite being asked not to.
fn unfenced(answer: &str) -> String {
    let answer = answer.trim();
    let inner = answer
        .strip_prefix("```")
        .and_then(|rest| rest.strip_suffix("```"))
        .map(|inner| inner.split_once('\n').map_or(inner, |(_, body)| body));

    inner.unwrap_or(answer).trim().to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_long_diff_is_cut_and_lockfiles_go_first() {
        let diffs = vec![
            ("Cargo.lock".to_owned(), "lock\n".repeat(10)),
            ("src/main.rs".to_owned(), "+code\n".repeat(DIFF_LIMIT)),
        ];

        let limited = limited_diff(&diffs);

        assert!(limited.starts_with("+code\n"));
        assert!(!limited.contains("lock"));
        assert!(limited.ends_with("[The rest of the diff is left out.]\n"));
        assert!(limited.len() < DIFF_LIMIT + 100);
    }

    #[test]
    fn the_prompt_carries_the_style_history_conversation_and_counts() {
        let entries = [Entry {
            path: "src/new.rs".into(),
            from: Some("src/old.rs".into()),
            status: Status::Renamed,
        }];
        let prompt = drafting_prompt(&Drafting {
            style: Some("ABC-123: subject"),
            branch: Some("feature/ABC-123-parser".into()),
            subjects: vec!["ABC-99: earlier".into()],
            exchange: "User: fix the parser\n\n".into(),
            diffs: vec![("src/new.rs".into(), "+a\n+b\n-c\n".into())],
            entries: &entries,
        });

        assert!(prompt.starts_with("Write the commit message for the change below."));
        assert!(prompt.contains("Follow this commit style:\nABC-123: subject"));
        assert!(prompt.contains("Branch: feature/ABC-123-parser"));
        assert!(prompt.contains("- ABC-99: earlier"));
        assert!(prompt.contains("User: fix the parser"));
        assert!(prompt.contains("- renamed src/new.rs (from src/old.rs), +2 -1"));
    }

    #[test]
    fn a_fenced_answer_loses_its_fence() {
        assert_eq!(unfenced("```text\nfix: the parser\n```"), "fix: the parser");
        assert_eq!(unfenced("fix: the parser\n\nBody."), "fix: the parser\n\nBody.");
    }
}
