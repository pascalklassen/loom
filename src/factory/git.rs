//! The git commands Loom runs itself.

use laravel::prelude::*;
use laravel::process::{Process, ProcessResult};

use super::github::Identity;
use crate::models::User;

/// Arguments that make a commit Loom's own, whoever's git it runs in.
pub const AS_LOOM: [&str; 4] = ["-c", "user.name=Loom", "-c", "user.email=loom@localhost"];

/// git never asks for a password or opens an editor while Loom waits on it: Loom runs headless,
/// with the user's own credential helper or none.
pub const QUIET: [(&str, &str); 3] = [
    ("GIT_TERMINAL_PROMPT", "0"),
    ("GIT_EDITOR", "true"),
    ("GCM_INTERACTIVE", "never"),
];

/// Whose name the commits a git command makes carry: the User whose work they are. The implicit
/// User authors nothing of their own, so the desktop's commits stay as they always were: Loom's
/// where the command says so, else the machine's own git identity.
#[derive(Clone, Debug, Default)]
pub struct Author(Option<(String, String)>);

impl Author {
    pub fn of(user: &User) -> Self {
        Author((!user.implicit).then(|| (user.name.clone(), user.email.clone())))
    }

    pub async fn of_user(user_id: i64) -> laravel::Result<Self> {
        Ok(Self::of(&User::find_or_fail(user_id).await?))
    }

    /// The environment that authors and commits as the User, which wins over any `user.name` and
    /// `user.email`, `AS_LOOM`'s among them.
    fn envs(&self) -> Vec<(&'static str, &str)> {
        match &self.0 {
            Some((name, email)) => vec![
                ("GIT_AUTHOR_NAME", name.as_str()),
                ("GIT_AUTHOR_EMAIL", email.as_str()),
                ("GIT_COMMITTER_NAME", name.as_str()),
                ("GIT_COMMITTER_EMAIL", email.as_str()),
            ],
            None => Vec::new(),
        }
    }
}

pub async fn run(cwd: &str, arguments: &[&str]) -> laravel::Result<ProcessResult> {
    git(cwd, arguments).run().await
}

/// Runs a git command whose commits `author` makes.
pub async fn run_as(author: &Author, cwd: &str, arguments: &[&str]) -> laravel::Result<ProcessResult> {
    git(cwd, arguments).envs(author.envs()).run().await
}

/// Runs a git command whose commits `author` makes, reading `input` on its standard input.
pub async fn run_with_input_as(
    author: &Author,
    cwd: &str,
    arguments: &[&str],
    input: &str,
) -> laravel::Result<ProcessResult> {
    git(cwd, arguments)
        .envs(author.envs())
        .input(input.as_bytes().to_vec())
        .run()
        .await
}

fn git(cwd: &str, arguments: &[&str]) -> Process {
    let command: Vec<&str> = std::iter::once("git").chain(arguments.iter().copied()).collect();

    Process::new(command).path(cwd).envs(QUIET).timeout(5.minutes())
}

/// Runs a git command that publishes to the remote, such as a push, as `identity`.
pub async fn publish(identity: &Identity, cwd: &str, arguments: &[&str]) -> laravel::Result<ProcessResult> {
    as_identity(identity.token()?, cwd, arguments).run().await
}

/// Runs a git command that only reads from the remote, such as a fetch, as `identity`. For a
/// served User without a token it doesn't run: the server's own logins aren't theirs.
pub async fn fetch(identity: &Identity, cwd: &str, arguments: &[&str]) -> laravel::Result<ProcessResult> {
    as_identity(identity.token()?, cwd, arguments).run().await
}

/// git with the token, when there is one, as the only credentials it offers GitHub.
fn as_identity(token: Option<&str>, cwd: &str, arguments: &[&str]) -> Process {
    let Some(token) = token else {
        return git(cwd, arguments);
    };

    let helper = format!("{GITHUB_HELPER}={}", Identity::credential_helper());
    // The empty helper first drops the machine's own, so only the token is ever offered.
    let reset = format!("{GITHUB_HELPER}=");
    let arguments: Vec<&str> = ["-c", reset.as_str(), "-c", helper.as_str()]
        .into_iter()
        .chain(arguments.iter().copied())
        .collect();

    git(cwd, &arguments).env("GH_TOKEN", token)
}

const GITHUB_HELPER: &str = "credential.https://github.com.helper";

/// Runs a git command that must succeed and returns what it printed.
pub async fn output(cwd: &str, arguments: &[&str]) -> laravel::Result<String> {
    output_of(run(cwd, arguments).await?)
}

/// Runs a git command whose commits `author` makes, which must succeed, and returns what it printed.
pub async fn output_as(author: &Author, cwd: &str, arguments: &[&str]) -> laravel::Result<String> {
    output_of(run_as(author, cwd, arguments).await?)
}

fn output_of(result: ProcessResult) -> laravel::Result<String> {
    Ok(result.ensure_successful()?.output().trim().to_owned())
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

/// The paths `git status` lists as uncommitted or untracked: each untracked file on its own, and
/// a renamed file under both its paths.
pub async fn uncommitted_paths(cwd: &str) -> laravel::Result<Vec<String>> {
    // Not trimmed: the first entry's status may start with a space.
    let result = run(cwd, &["status", "--porcelain", "-z", "--untracked-files=all"])
        .await?
        .ensure_successful()?;
    let status = result.output();

    let mut paths = Vec::new();
    let mut entries = status.split('\0').filter(|entry| !entry.is_empty());

    while let Some(entry) = entries.next() {
        paths.push(entry.get(3..).unwrap_or_default().to_owned());

        // A rename or copy is followed by the path it came from.
        if matches!(entry.chars().next(), Some('R' | 'C'))
            && let Some(from) = entries.next()
        {
            paths.push(from.to_owned());
        }
    }

    Ok(paths)
}

/// A file whose diff is longer than this keeps only its header and its counts.
const LARGEST_FILE_DIFF: usize = 1024 * 1024;

/// The patch of a Worktree's files as they are now, committed or not, against where HEAD forked
/// from `against`. Untracked files are included unless ignored. The files are staged into a copy
/// of the Worktree's index, so its own index is never touched. A `leave_out` folder isn't part of it.
pub async fn change(cwd: &str, against: &str, leave_out: Option<&str>) -> laravel::Result<String> {
    let fork = output(cwd, &["merge-base", against, "HEAD"]).await?;
    let index = std::env::temp_dir().join(format!("loom-index-{}", laravel::str::random(12)));
    let own_index = std::path::Path::new(cwd).join(output(cwd, &["rev-parse", "--git-path", "index"]).await?);

    // A copy keeps git's record of which files are unchanged, so it doesn't hash every file again.
    let patch = async {
        if tokio::fs::copy(&own_index, &index).await.is_err() {
            run_with_index(cwd, &index, &["read-tree", "HEAD"]).await?;
        }

        diff_through(cwd, &index, &fork, leave_out).await
    }
    .await;
    let _ = tokio::fs::remove_file(&index).await;

    Ok(file_diffs(&patch?).into_iter().map(keep_small).collect())
}

async fn diff_through(
    cwd: &str,
    index: &std::path::Path,
    fork: &str,
    leave_out: Option<&str>,
) -> laravel::Result<String> {
    run_with_index(cwd, index, &["add", "--all"]).await?;

    let left_out = leave_out.map(|folder| format!(":(top,exclude){folder}"));
    let mut arguments = vec![
        "-c",
        "core.quotePath=false",
        "diff",
        "--cached",
        "--no-color",
        "--no-ext-diff",
        "--find-renames",
        "--src-prefix=a/",
        "--dst-prefix=b/",
        fork,
        "--",
        ":/",
    ];
    arguments.extend(left_out.as_deref());

    run_with_index(cwd, index, &arguments).await
}

async fn run_with_index(cwd: &str, index: &std::path::Path, arguments: &[&str]) -> laravel::Result<String> {
    let result = git(cwd, arguments)
        .env("GIT_INDEX_FILE", index.display().to_string())
        .run()
        .await?
        .ensure_successful()?;

    Ok(result.output().into_owned())
}

/// Each file's part of a patch, from its `diff --git` line up to the next one.
pub fn file_diffs(patch: &str) -> Vec<&str> {
    let mut starts: Vec<usize> = patch
        .match_indices("diff --git ")
        .map(|(at, _)| at)
        .filter(|at| *at == 0 || patch.as_bytes()[at - 1] == b'\n')
        .collect();
    starts.push(patch.len());

    starts.windows(2).map(|pair| &patch[pair[0]..pair[1]]).collect()
}

/// A file's diff as it is, or only its header and counts when it is too large to keep.
fn keep_small(file: &str) -> String {
    if file.len() <= LARGEST_FILE_DIFF {
        return file.to_owned();
    }

    let mut lines = file.lines();
    let header: Vec<&str> = lines.by_ref().take_while(|line| !line.starts_with("@@")).collect();
    let (added, removed) = line_counts(lines);

    format!("{}\n{TOO_LARGE} +{added} -{removed}\n", header.join("\n"))
}

/// The lines a file's hunks add and remove.
pub fn line_counts<'a>(hunks: impl Iterator<Item = &'a str>) -> (u64, u64) {
    hunks.fold((0, 0), |(added, removed), line| {
        if line.starts_with('+') {
            (added + 1, removed)
        } else if line.starts_with('-') {
            (added, removed + 1)
        } else {
            (added, removed)
        }
    })
}

/// Marks a file whose diff Loom didn't keep; followed by its counts.
pub const TOO_LARGE: &str = "Loom: too large to keep";

pub async fn add_worktree(project_path: &str, worktree: &str, branch: &str, from: &str) -> laravel::Result<()> {
    ignore_worktrees(project_path).await?;
    output(project_path, &["worktree", "add", "-b", branch, worktree, from]).await?;

    Ok(())
}

/// Removes a Worktree and its branch. A Claude Code process that was just told to stop may hold
/// the folder open for a moment longer, so the removal is retried for a few seconds.
pub async fn remove_worktree(project_path: &str, worktree: &str, branch: &str) {
    super::links::remove(worktree).await;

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
