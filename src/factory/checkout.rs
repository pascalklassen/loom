//! The Project's own checkout against its remote: the Fast-forward Loom makes after it lands work
//! on the remote's Base branch (ADR 0008), where the checkout stands for the Project page, and the
//! Pull the user asks for there.

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use super::commits::{self, first_line};
use super::gates::Checked;
use super::git;
use super::github::Identity;
use super::working_copy::{Pulled, Standing, WorkingCopy};
use crate::models::{Project, Session, User};
use crate::sessions::SessionHub;

/// How long the Project page shows what the remote last said. Any change anywhere reloads the
/// page, and each look asks the remote over the network.
const STANDING_KEPT: Duration = Duration::from_secs(30);

static STANDINGS: LazyLock<Mutex<HashMap<String, Kept>>> = LazyLock::new(Default::default);

/// What the Project page last learned about a checkout, and how many times Loom has changed the
/// checkout since Loom started, so a look that began before a change doesn't keep what it saw.
#[derive(Default)]
struct Kept {
    changes: u64,
    last: Option<(Instant, Standing)>,
}

/// Held while Loom changes a checkout. Once it drops, the Project page asks the checkout afresh.
pub struct Changing(String);

impl Drop for Changing {
    fn drop(&mut self) {
        if let Ok(mut standings) = STANDINGS.lock() {
            let kept = standings.entry(std::mem::take(&mut self.0)).or_default();
            kept.changes += 1;
            kept.last = None;
        }
    }
}

/// Marks the checkout at `path` as being changed by Loom, until what is returned drops.
pub fn changing(path: &str) -> Changing {
    Changing(path.to_owned())
}

/// Fast-forwards the checkout after `landed` reached the remote's Base branch, and keeps why it
/// couldn't on what landed, for its page to say.
pub async fn fast_forward_after(
    landed: Checked,
    project: &Project,
    identity: &Identity,
    base: &str,
) -> laravel::Result<()> {
    let failed = fast_forward(project, identity, base).await;
    landed.record_fast_forward(failed).await?;
    landed.announce(&*laravel::resolve::<SessionHub>().await?).await?;

    Ok(())
}

/// Moves the checkout's own Base branch up to the remote's, after Loom landed work there. Only a
/// fast-forward that git allows without touching uncommitted changes, whichever branch is
/// checked out. Returns why the checkout was left alone, when it had to be.
pub async fn fast_forward(project: &Project, identity: &Identity, base: &str) -> Option<String> {
    let path = project.path.as_str();
    let _changing = changing(path);

    let local = format!("refs/heads/{base}");
    let remote = format!("refs/remotes/origin/{base}");

    let fetched = git::fetch(identity, path, &["fetch", "--quiet", "--prune", "origin"]).await;

    if let Err(error) = fetched.and_then(|result| Ok(result.ensure_successful()?)) {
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

/// Where the Project's checkout stands against its remote, for the Project page, fetched as its
/// `viewer`. A Folder Project has no remote, and a folder under no version control nothing to
/// stand against.
pub async fn standing(project: &Project, viewer: &Identity) -> Option<Standing> {
    if project.is_folder() {
        return None;
    }

    let changes = {
        let mut standings = STANDINGS.lock().ok()?;
        let kept = standings.entry(project.path.clone()).or_default();
        if let Some((at, standing)) = &kept.last
            && at.elapsed() < STANDING_KEPT
        {
            return Some(standing.clone());
        }

        kept.changes
    };

    let standing = WorkingCopy::of(&project.path)?.standing(viewer).await;

    if let Ok(mut standings) = STANDINGS.lock() {
        let kept = standings.entry(project.path.clone()).or_default();
        if kept.changes == changes {
            kept.last = Some((Instant::now(), standing.clone()));
        }
    }

    Some(standing)
}

/// Brings the Project's checkout level with its remote, as a Chat's Pull does: git rebases the
/// current branch onto what it tracks, SVN updates. Conflicts go to a new Chat in the Project,
/// which is returned.
pub async fn pull(hub: &SessionHub, user: &User, project: &Project) -> laravel::Result<Option<Session>> {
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

    let pulled = {
        let _changing = changing(&project.path);
        working_copy.pull(&Identity::of(user)).await
    };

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

    let resolver = commits::start_resolver(hub, user.id, project, &files, None).await?;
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
