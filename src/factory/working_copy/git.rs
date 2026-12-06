//! A Chat's Project as a git repository: commits the ticked paths, pushes the branch to where it
//! tracks, and pulls by rebasing onto the remote.

use std::path::Path;

use laravel::process::ProcessResult;

use super::{
    Entry, Pulled, Standing, Status, TempFile, Unpublished, Vcs, failure, output_of, process_error, untracked_diff,
};
use crate::factory::git;
use crate::factory::github::Identity;

/// What the current branch tracks.
enum Upstream {
    /// A branch on a remote, such as `origin` and `refs/heads/dev`.
    Remote(String, String),
    /// Another branch of the same repository, which a push can't go to.
    Local,
    None,
}

pub struct GitCopy {
    pub(super) root: String,
}

impl GitCopy {
    pub(super) async fn refused(&self) -> Option<String> {
        if !self.run(&["--version"]).await.is_ok_and(|result| result.successful()) {
            return Some("Install git to commit from Loom.".to_owned());
        }

        if let Some(doing) = self.in_the_middle_of().await {
            return Some(format!("The Project is in the middle of {doing}. Finish it first."));
        }

        if self.current_branch().await.is_none() {
            return Some("The Project is on a detached HEAD, so there is no branch to commit to.".to_owned());
        }

        None
    }

    /// The operation git is part way through in the checkout, such as a rebase.
    pub async fn in_the_middle_of(&self) -> Option<&'static str> {
        for (marker, doing) in [
            ("MERGE_HEAD", "a merge"),
            ("rebase-merge", "a rebase"),
            ("rebase-apply", "a rebase"),
            ("CHERRY_PICK_HEAD", "a cherry-pick"),
            ("REVERT_HEAD", "a revert"),
        ] {
            if let Ok(path) = self.output(&["rev-parse", "--git-path", marker]).await
                && Path::new(&self.root).join(path).exists()
            {
                return Some(doing);
            }
        }

        None
    }

    pub(super) async fn entries(&self) -> laravel::Result<Vec<Entry>> {
        let result = self
            .run(&[
                "-c",
                "core.quotePath=false",
                "status",
                "--porcelain=v1",
                "-z",
                "--untracked-files=all",
            ])
            .await?
            .ensure_successful()?;

        Ok(entries(&result.output()))
    }

    pub(super) async fn current_branch(&self) -> Option<String> {
        self.output(&["symbolic-ref", "--quiet", "--short", "HEAD"])
            .await
            .ok()
            .filter(|branch| !branch.is_empty())
    }

    pub(super) async fn recent_subjects(&self, count: usize) -> Vec<String> {
        self.output(&["log", "-n", &count.to_string(), "--format=%s"])
            .await
            .map(|log| log.lines().map(str::to_owned).collect())
            .unwrap_or_default()
    }

    pub(super) async fn diffs(&self, entries: &[Entry]) -> Vec<(String, String)> {
        let mut diffs = Vec::new();

        for entry in entries {
            let diff = if entry.status == Status::Untracked {
                untracked_diff(&self.root, &entry.path).await
            } else {
                let mut arguments = vec![
                    "-c",
                    "core.quotePath=false",
                    "--literal-pathspecs",
                    "diff",
                    "--no-color",
                    "--no-ext-diff",
                    "--find-renames",
                    "HEAD",
                    "--",
                    &entry.path,
                ];
                arguments.extend(entry.from.as_deref());

                output_of(self.run(&arguments).await).unwrap_or_default()
            };

            diffs.push((entry.path.clone(), diff));
        }

        diffs
    }

    /// Stages and commits exactly the given paths, a rename with where it came from, leaving
    /// anything else staged as it was.
    pub(super) async fn commit(
        &self,
        author: &git::Author,
        entries: &[Entry],
        message: &str,
    ) -> Result<String, String> {
        let mut paths: Vec<&str> = Vec::new();
        for entry in entries {
            paths.push(&entry.path);
            paths.extend(entry.from.as_deref());
        }

        let pathspec = TempFile::new(paths.join("\0").into_bytes()).await?;
        let from_file = format!("--pathspec-from-file={}", pathspec.path());

        self.run(&["--literal-pathspecs", "add", "--all", &from_file, "--pathspec-file-nul"])
            .await
            .map_err(|error| error.to_string())
            .and_then(failure)?;

        let committed = git::run_with_input_as(
            author,
            &self.root,
            &[
                "--literal-pathspecs",
                "commit",
                "--file=-",
                // Keeps lines that start with `#`, such as an issue number at the start of the subject.
                "--cleanup=whitespace",
                &from_file,
                "--pathspec-file-nul",
            ],
            message,
        )
        .await
        .map_err(|error| error.to_string())?;
        failure(committed)?;

        self.output(&["rev-parse", "--short", "HEAD"])
            .await
            .map_err(|error| error.to_string())
    }

    /// Pushes the current branch to its upstream, or else to `origin` under its own name, which
    /// then becomes its upstream unless it tracks a branch of its own repository. Returns where it
    /// went, such as `origin/dev`.
    pub async fn push(&self, identity: &Identity) -> Result<String, Unpublished> {
        let branch = self
            .current_branch()
            .await
            .ok_or_else(|| Unpublished::failed("The Project is on a detached HEAD."))?;

        let (remote, arguments) = match self.upstream(&branch).await {
            Upstream::Remote(remote, merge) => (
                format!("{remote}/{}", merge.trim_start_matches("refs/heads/")),
                vec!["push".to_owned(), remote, format!("HEAD:{merge}")],
            ),
            upstream => {
                if self.output(&["remote", "get-url", "origin"]).await.is_err() {
                    return Err(Unpublished::failed(format!(
                        "The branch {branch} has no upstream on a remote, and the Project has no remote called \
                         origin to push it to."
                    )));
                }

                let mut arguments = vec!["push".to_owned()];
                if matches!(upstream, Upstream::None) {
                    arguments.push("--set-upstream".to_owned());
                }
                arguments.extend(["origin".to_owned(), branch.clone()]);

                (format!("origin/{branch}"), arguments)
            }
        };

        let arguments: Vec<&str> = arguments.iter().map(String::as_str).collect();
        let result = git::publish(identity, &self.root, &arguments)
            .await
            .map_err(|error| Unpublished::failed(error.to_string()))?;

        if result.successful() {
            return Ok(remote);
        }

        let error = process_error(&result);

        Err(Unpublished {
            behind: rejected(&error),
            error,
        })
    }

    async fn upstream(&self, branch: &str) -> Upstream {
        let setting = async |name: &str| {
            self.output(&["config", &format!("branch.{branch}.{name}")])
                .await
                .ok()
                .filter(|value| !value.is_empty())
        };

        match (setting("remote").await, setting("merge").await) {
            (Some(remote), Some(_)) if remote == "." => Upstream::Local,
            (Some(remote), Some(merge)) => Upstream::Remote(remote, merge),
            _ => Upstream::None,
        }
    }

    /// Fetches what the current branch tracks, then counts the commits between the two.
    pub(super) async fn standing(&self, identity: &Identity) -> Standing {
        let branch = self.current_branch().await;
        let has_remote = self.output(&["remote"]).await.is_ok_and(|remotes| !remotes.is_empty());
        let error = if has_remote {
            match git::fetch(identity, &self.root, &["fetch", "--quiet", "--prune"]).await {
                Ok(result) if result.successful() => None,
                Ok(result) => Some(process_error(&result)),
                Err(error) => Some(error.to_string()),
            }
        } else {
            None
        };

        let upstream = match &branch {
            Some(_) => self
                .output(&["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"])
                .await
                .ok()
                .filter(|upstream| !upstream.is_empty()),
            None => None,
        };
        let counts = match &upstream {
            Some(_) => self
                .output(&["rev-list", "--left-right", "--count", "HEAD...@{upstream}"])
                .await
                .ok()
                .and_then(|counts| ahead_and_behind(&counts)),
            None => None,
        };

        Standing {
            vcs: Vcs::Git,
            branch,
            upstream,
            ahead: counts.map(|(ahead, _)| ahead),
            behind: counts.map(|(_, behind)| behind),
            error,
        }
    }

    /// Rebases the branch onto what it tracks on the remote, stashing the user's other edits for
    /// the rebase and bringing them back after it.
    pub(super) async fn pull(&self, identity: &Identity) -> Result<Pulled, String> {
        let branch = self
            .current_branch()
            .await
            .ok_or_else(|| "The Project is on a detached HEAD.".to_owned())?;

        let mut arguments = vec!["pull".to_owned(), "--rebase".to_owned(), "--autostash".to_owned()];
        if !matches!(self.upstream(&branch).await, Upstream::Remote(..)) {
            arguments.extend(["origin".to_owned(), branch]);
        }

        let arguments: Vec<&str> = arguments.iter().map(String::as_str).collect();
        let result = git::fetch(identity, &self.root, &arguments)
            .await
            .map_err(|error| error.to_string())?;
        let conflicts: Vec<String> = self
            .output(&["-c", "core.quotePath=false", "diff", "--name-only", "--diff-filter=U"])
            .await
            .unwrap_or_default()
            .lines()
            .map(str::to_owned)
            .collect();

        match (result.successful(), conflicts.is_empty()) {
            (true, true) => Ok(Pulled::Clean),
            (true, false) => Ok(Pulled::StashConflicts(conflicts)),
            (false, false) => Ok(Pulled::Conflicts(conflicts)),
            (false, true) => Err(process_error(&result)),
        }
    }

    async fn run(&self, arguments: &[&str]) -> laravel::Result<ProcessResult> {
        git::run(&self.root, arguments).await
    }

    async fn output(&self, arguments: &[&str]) -> laravel::Result<String> {
        git::output(&self.root, arguments).await
    }
}

/// `git status --porcelain=v1 -z`: each entry is `XY path`, and a rename or copy is followed by
/// the path it came from.
fn entries(output: &str) -> Vec<Entry> {
    let mut entries = Vec::new();
    let mut fields = output.split('\0').filter(|field| !field.is_empty());

    while let Some(field) = fields.next() {
        let Some((code, path)) = field.split_at_checked(3) else {
            continue;
        };
        let code = code.trim_end();
        let (index, tree) = (code.chars().next().unwrap_or(' '), code.chars().nth(1).unwrap_or(' '));
        let renamed = matches!(index, 'R' | 'C');
        let from = renamed.then(|| fields.next().map(str::to_owned)).flatten();

        let status = match (index, tree) {
            ('?', _) => Status::Untracked,
            ('U', _) | (_, 'U') | ('A', 'A') | ('D', 'D') => Status::Conflicted,
            ('D', _) | (_, 'D') => Status::Deleted,
            ('R', _) => Status::Renamed,
            ('A' | 'C', _) => Status::Added,
            _ => Status::Modified,
        };

        entries.push(Entry {
            path: path.to_owned(),
            from: if status == Status::Renamed { from } else { None },
            status,
        });
    }

    entries
}

/// `git rev-list --left-right --count HEAD...@{upstream}`: the commits only the branch has, then
/// those only its upstream has.
fn ahead_and_behind(counts: &str) -> Option<(u64, u64)> {
    let (ahead, behind) = counts.split_once(char::is_whitespace)?;

    Some((ahead.trim().parse().ok()?, behind.trim().parse().ok()?))
}

/// Whether git refused a push because the remote has commits the branch doesn't.
fn rejected(error: &str) -> bool {
    ["[rejected]", "non-fast-forward", "fetch first"]
        .iter()
        .any(|sign| error.contains(sign))
}

#[cfg(test)]
mod tests {
    use super::super::entry;
    use super::*;

    #[test]
    fn status_names_each_file_and_where_a_rename_came_from() {
        let output = " M src/main.rs\0?? notes/new file.md\0R  src/new.rs\0src/old.rs\0 D gone.txt\0UU both.rs\0";

        assert_eq!(
            entries(output),
            [
                entry("src/main.rs", Status::Modified),
                entry("notes/new file.md", Status::Untracked),
                Entry {
                    from: Some("src/old.rs".into()),
                    ..entry("src/new.rs", Status::Renamed)
                },
                entry("gone.txt", Status::Deleted),
                entry("both.rs", Status::Conflicted),
            ]
        );
    }

    #[test]
    fn counts_read_as_ahead_then_behind() {
        assert_eq!(ahead_and_behind("1\t3"), Some((1, 3)));
        assert_eq!(ahead_and_behind("nonsense"), None);
    }

    #[test]
    fn tells_a_remote_that_moved_ahead_from_other_failures() {
        assert!(rejected(" ! [rejected]        dev -> dev (fetch first)"));
        assert!(!rejected("fatal: Authentication failed for 'https://example.test/'"));
    }
}
