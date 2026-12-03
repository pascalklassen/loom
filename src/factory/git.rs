//! The git commands Loom runs itself.

use laravel::prelude::*;
use laravel::process::{Process, ProcessResult};

pub async fn run(cwd: &str, arguments: &[&str]) -> laravel::Result<ProcessResult> {
    let command: Vec<&str> = std::iter::once("git").chain(arguments.iter().copied()).collect();

    Process::new(command).path(cwd).timeout(5.minutes()).run().await
}

/// Runs a git command that must succeed and returns what it printed.
pub async fn output(cwd: &str, arguments: &[&str]) -> laravel::Result<String> {
    let result = run(cwd, arguments).await?.ensure_successful()?;

    Ok(result.output().trim().to_owned())
}

/// The root of the repository `path` is in, if it is in one.
pub async fn toplevel(path: &str) -> Option<String> {
    if !std::path::Path::new(path).is_dir() {
        return None;
    }

    output(path, &["rev-parse", "--show-toplevel"])
        .await
        .ok()
        .filter(|toplevel| !toplevel.is_empty())
}

/// The branch Efforts merge into when the Project doesn't name one: the remote's default branch,
/// or else the branch the main checkout is on.
pub async fn default_branch(project_path: &str) -> String {
    if let Ok(head) = output(project_path, &["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]).await
        && let Some(branch) = head.strip_prefix("origin/")
    {
        return branch.to_owned();
    }

    match output(project_path, &["branch", "--show-current"]).await {
        Ok(branch) if !branch.is_empty() => branch,
        _ => "main".to_owned(),
    }
}

/// The ref a new Effort is cut from and compared against: the remote's Base branch when there is
/// one, so a stale local branch doesn't matter.
pub async fn base_ref(project_path: &str, base_branch: &str) -> String {
    let remote = format!("origin/{base_branch}");

    if run(project_path, &["rev-parse", "--verify", "--quiet", &remote])
        .await
        .is_ok_and(|result| result.successful())
    {
        remote
    } else {
        base_branch.to_owned()
    }
}

pub async fn head(cwd: &str) -> laravel::Result<String> {
    output(cwd, &["rev-parse", "HEAD"]).await
}

/// What `git status` lists as uncommitted or untracked, empty when the checkout is clean.
pub async fn uncommitted(cwd: &str) -> laravel::Result<String> {
    output(cwd, &["status", "--porcelain"]).await
}

pub async fn add_worktree(project_path: &str, worktree: &str, branch: &str, from: &str) -> laravel::Result<()> {
    ignore_worktrees(project_path).await?;
    output(project_path, &["worktree", "add", "-b", branch, worktree, from]).await?;

    Ok(())
}

/// Removes a Worktree and its branch. A Claude Code process that was just told to stop may hold
/// the folder open for a moment longer, so the removal is retried for a few seconds.
pub async fn remove_worktree(project_path: &str, worktree: &str, branch: &str) {
    for _ in 0..20 {
        let _ = run(project_path, &["worktree", "remove", "--force", worktree]).await;

        // Once git has let go of the Worktree it no longer knows the path, and on Windows the
        // folder itself can outlive it while the process holds it, so the folder is removed too.
        if !std::path::Path::new(worktree).exists() || tokio::fs::remove_dir_all(worktree).await.is_ok() {
            break;
        }

        laravel::task::sleep(300.milliseconds()).await;
    }

    let _ = run(project_path, &["worktree", "prune"]).await;
    let _ = run(project_path, &["branch", "-D", branch]).await;
}

/// Keeps Loom's Worktrees out of the Project's own `git status` without touching a tracked file.
async fn ignore_worktrees(project_path: &str) -> laravel::Result<()> {
    const PATTERN: &str = ".loom/worktrees/";

    let common = output(project_path, &["rev-parse", "--git-common-dir"]).await?;
    let common = std::path::Path::new(project_path).join(common);
    let exclude = common.join("info").join("exclude");
    let current = tokio::fs::read_to_string(&exclude).await.unwrap_or_default();

    if current.lines().any(|line| line.trim() == PATTERN) {
        return Ok(());
    }

    tokio::fs::create_dir_all(common.join("info")).await?;
    let separator = if current.is_empty() || current.ends_with('\n') {
        ""
    } else {
        "\n"
    };
    tokio::fs::write(&exclude, format!("{current}{separator}{PATTERN}\n")).await?;

    Ok(())
}
