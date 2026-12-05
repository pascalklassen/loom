//! The Project's own checkout against its remote: the Fast-forward Loom makes after it lands work
//! on the remote's Base branch (ADR 0008), where the checkout stands for the Project page, and the
//! Pull the user asks for there.

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use laravel::model::update;

use super::gates::Checked;
use super::working_copy::{Pulled, Standing, WorkingCopy};
use super::{commits, git};
use crate::models::session::kind;
use crate::models::{Effort, Map, Project, Release, Session, Triage};
use crate::sessions::{NewSession, SessionHub};

/// How long the Project page shows what the remote last said. Any change anywhere reloads the
/// page, and each look asks the remote over the network.
const STANDING_KEPT: Duration = Duration::from_secs(30);

static STANDINGS: LazyLock<Mutex<HashMap<String, (Instant, Standing)>>> = LazyLock::new(Default::default);

/// Fast-forwards the checkout after `landed` reached the remote's Base branch, and keeps why it
/// couldn't on what landed, for its page to say.
pub async fn fast_forward_after(landed: Checked, project: &Project, base: &str) -> laravel::Result<()> {
    let failed = fast_forward(project, base).await;

    match landed {
        Checked::Effort { effort_id, .. } => {
            update!(Effort::query().filter(Effort::id.eq(effort_id)) { fast_forward_failed: failed }).await?;
        }
        Checked::Map(map_id) => {
            update!(Map::query().filter(Map::id.eq(map_id)) { fast_forward_failed: failed }).await?;
        }
        Checked::Triage(triage_id) => {
            update!(Triage::query().filter(Triage::id.eq(triage_id)) { fast_forward_failed: failed }).await?;
        }
        Checked::Release(release_id) => {
            update!(Release::query().filter(Release::id.eq(release_id)) { fast_forward_failed: failed }).await?;
        }
    }

    landed.announce(&*laravel::resolve::<SessionHub>().await?);

    Ok(())
}

/// Moves the checkout's own Base branch up to the remote's, after Loom landed work there. Only a
/// fast-forward that git allows without touching uncommitted changes, whichever branch is
/// checked out. Returns why the checkout was left alone, when it had to be.
pub async fn fast_forward(project: &Project, base: &str) -> Option<String> {
    let path = project.path.as_str();
    forget(path);

    let local = format!("refs/heads/{base}");
    let remote = format!("refs/remotes/origin/{base}");

    if let Err(error) = git::output(path, &["fetch", "--quiet", "--prune", "origin"]).await {
        return Some(format!(
            "Loom couldn't fetch from origin: {}",
            first_line(&error.to_string())
        ));
    }

    // Without a local Base branch there is nothing of the user's to bring up to date.
    if !verifies(path, &local).await || !verifies(path, &remote).await || is_ancestor(path, &remote, &local).await {
        return None;
    }

    if !is_ancestor(path, &local, &remote).await {
        return Some(format!(
            "`{base}` has commits of its own that `origin/{base}` doesn't, so it can't simply move forward."
        ));
    }

    let checkout = WorkingCopy::of(path);
    if let Some(WorkingCopy::Git(copy)) = &checkout
        && let Some(doing) = copy.in_the_middle_of().await
    {
        return Some(format!("the checkout is in the middle of {doing}."));
    }

    let on_base = matches!(&checkout, Some(copy) if copy.branch().await.as_deref() == Some(base));
    let moved = if on_base {
        git::run(path, &["merge", "--ff-only", "--quiet", &remote]).await
    } else {
        git::run(path, &["fetch", "--quiet", ".", &format!("{remote}:{local}")]).await
    };

    match moved {
        Ok(result) if result.successful() => None,
        Ok(result) if result.error_output().contains("would be overwritten") => Some(format!(
            "uncommitted changes in the checkout touch files the new commits on `{base}` change."
        )),
        Ok(result) => Some(first_line(&result.error_output()).to_owned()),
        Err(error) => Some(first_line(&error.to_string()).to_owned()),
    }
}

/// Where the Project's checkout stands against its remote, for the Project page. A Folder Project
/// has no remote, and a folder under no version control nothing to stand against.
pub async fn standing(project: &Project) -> Option<Standing> {
    if project.is_folder() {
        return None;
    }

    if let Some((at, standing)) = STANDINGS.lock().ok()?.get(&project.path)
        && at.elapsed() < STANDING_KEPT
    {
        return Some(standing.clone());
    }

    let standing = WorkingCopy::of(&project.path)?.standing().await;

    if let Ok(mut standings) = STANDINGS.lock() {
        standings.insert(project.path.clone(), (Instant::now(), standing.clone()));
    }

    Some(standing)
}

/// Forgets what the remote last said about the checkout at `path`, once Loom changed it.
pub fn forget(path: &str) {
    if let Ok(mut standings) = STANDINGS.lock() {
        standings.remove(path);
    }
}

/// Brings the Project's checkout level with its remote, as a Chat's Pull does: git rebases the
/// current branch onto what it tracks, SVN updates. Conflicts go to a new Chat in the Project,
/// which is returned.
pub async fn pull(hub: &SessionHub, project: &Project) -> laravel::Result<Option<Session>> {
    if project.is_folder() {
        laravel::abort!(409, "A Folder Project has no remote to pull from.");
    }

    let Some(working_copy) = WorkingCopy::of(&project.path) else {
        laravel::abort!(
            409,
            "This Project's folder is under neither git nor SVN, so there is nothing to pull."
        );
    };

    if let Some(refused) = working_copy.refused().await {
        laravel::abort!(409, "{refused}");
    }

    let pulled = working_copy.pull().await;
    forget(&project.path);

    let (files, task) = match pulled {
        Ok(Pulled::Clean) => return Ok(None),
        Ok(Pulled::Conflicts(files)) => {
            let task = format!(
                "{} Don't push or commit anything else.",
                commits::resolve_task(working_copy.vcs(), &files)
            );

            (files, task)
        }
        Ok(Pulled::StashConflicts(files)) => {
            let task = commits::stash_conflict_task(&files);

            (files, task)
        }
        Err(error) => laravel::abort!(409, "The pull failed: {}", first_line(&error)),
    };

    let resolver = hub
        .create(NewSession {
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
            permission_mode: "default".to_owned(),
            model: None,
            reasoning_level: None,
        })
        .await?;
    hub.send(resolver.id, &task).await?;

    Ok(Some(resolver))
}

async fn verifies(path: &str, reference: &str) -> bool {
    git::run(path, &["rev-parse", "--verify", "--quiet", reference])
        .await
        .is_ok_and(|result| result.successful())
}

async fn is_ancestor(path: &str, ancestor: &str, of: &str) -> bool {
    git::run(path, &["merge-base", "--is-ancestor", ancestor, of])
        .await
        .is_ok_and(|result| result.successful())
}

fn first_line(text: &str) -> &str {
    text.lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .unwrap_or_default()
}
