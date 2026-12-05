//! The Project's own checkout as a Chat's Commit and Pull see it: a git repository or an SVN
//! working copy, driven with the user's own credentials and never prompting for them (ADR 0008).

use std::path::Path;

use laravel::prelude::*;
use laravel::process::{Process, ProcessResult};
use serde::Serialize;

use crate::config::loom::Loom;
use crate::folders;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Vcs {
    Git,
    Svn,
}

/// One file `git status` or `svn status` lists, relative to the Project's folder.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Entry {
    pub path: String,
    /// Where a renamed file was before, which goes into the commit with it.
    pub from: Option<String>,
    pub status: &'static str,
}

pub mod status {
    pub const MODIFIED: &str = "modified";
    pub const ADDED: &str = "added";
    pub const DELETED: &str = "deleted";
    pub const RENAMED: &str = "renamed";
    /// Not under version control yet.
    pub const UNTRACKED: &str = "untracked";
    pub const CONFLICTED: &str = "conflicted";
}

/// Why a Commit's work isn't published yet, and whether a Pull would help.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Unpublished {
    pub error: String,
    /// The remote has moved ahead of the working copy.
    pub behind: bool,
}

/// What a Pull left behind.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Pulled {
    Clean,
    /// The files left in conflict, for the Chat to resolve.
    Conflicts(Vec<String>),
}

pub struct WorkingCopy {
    pub vcs: Vcs,
    pub root: String,
}

impl WorkingCopy {
    /// The version control the folder is under, if any.
    pub fn of(folder: &str) -> Option<Self> {
        let vcs = match folders::version_control(Path::new(folder))? {
            "git" => Vcs::Git,
            _ => Vcs::Svn,
        };

        Some(Self {
            vcs,
            root: folder.to_owned(),
        })
    }

    /// Why Loom can't commit here at all, such as a missing command-line client or a rebase under way.
    pub async fn refused(&self) -> Option<String> {
        if !self.client_installed().await {
            return Some(match self.vcs {
                Vcs::Git => "Install git to commit from Loom.".to_owned(),
                Vcs::Svn => "Install SVN's command-line client to commit from Loom. TortoiseSVN includes it when \
                             you choose its command line client tools."
                    .to_owned(),
            });
        }

        match self.vcs {
            Vcs::Git => self.git_refused().await,
            Vcs::Svn => self.svn_refused().await,
        }
    }

    async fn client_installed(&self) -> bool {
        let version = match self.vcs {
            Vcs::Git => self.git(&["--version"]).await,
            Vcs::Svn => self.svn(&["--version", "--quiet"]).await,
        };

        version.is_ok_and(|result| result.successful())
    }

    async fn git_refused(&self) -> Option<String> {
        for (marker, doing) in [
            ("MERGE_HEAD", "a merge"),
            ("rebase-merge", "a rebase"),
            ("rebase-apply", "a rebase"),
            ("CHERRY_PICK_HEAD", "a cherry-pick"),
            ("REVERT_HEAD", "a revert"),
        ] {
            if let Ok(path) = self.git_output(&["rev-parse", "--git-path", marker]).await
                && Path::new(&self.root).join(path).exists()
            {
                return Some(format!("The Project is in the middle of {doing}. Finish it first."));
            }
        }

        if self.current_branch().await.is_none() {
            return Some("The Project is on a detached HEAD, so there is no branch to commit to.".to_owned());
        }

        None
    }

    async fn svn_refused(&self) -> Option<String> {
        let conflicted: Vec<String> = match self.entries().await {
            Ok(entries) => entries
                .into_iter()
                .filter(|entry| entry.status == status::CONFLICTED)
                .map(|entry| entry.path)
                .collect(),
            Err(error) => return Some(error.to_string()),
        };

        (!conflicted.is_empty()).then(|| {
            format!(
                "The working copy has conflicts in {}. Resolve them first.",
                conflicted.join(", ")
            )
        })
    }

    /// Every file that is changed, added, deleted or untracked, leaving out what is ignored.
    pub async fn entries(&self) -> laravel::Result<Vec<Entry>> {
        match self.vcs {
            Vcs::Git => {
                let result = self
                    .git(&[
                        "-c",
                        "core.quotePath=false",
                        "status",
                        "--porcelain=v1",
                        "-z",
                        "--untracked-files=all",
                    ])
                    .await?
                    .ensure_successful()?;

                Ok(git_entries(&result.output()))
            }
            Vcs::Svn => {
                let result = self.svn(&["status"]).await?.ensure_successful()?;

                Ok(svn_entries(&result.output()))
            }
        }
    }

    /// The branch the working copy is on: git's current branch, or where in the SVN repository it is.
    pub async fn branch(&self) -> Option<String> {
        match self.vcs {
            Vcs::Git => self.current_branch().await,
            Vcs::Svn => self
                .svn(&["info", "--show-item", "relative-url"])
                .await
                .ok()
                .filter(ProcessResult::successful)
                .map(|result| result.output().trim().to_owned())
                .filter(|branch| !branch.is_empty()),
        }
    }

    async fn current_branch(&self) -> Option<String> {
        self.git_output(&["symbolic-ref", "--quiet", "--short", "HEAD"])
            .await
            .ok()
            .filter(|branch| !branch.is_empty())
    }

    /// The subject lines of the latest commits, newest first, to draft a message in their style.
    pub async fn recent_subjects(&self, count: usize) -> Vec<String> {
        let count = count.to_string();

        match self.vcs {
            Vcs::Git => self
                .git_output(&["log", "-n", &count, "--format=%s"])
                .await
                .map(|log| log.lines().map(str::to_owned).collect())
                .unwrap_or_default(),
            Vcs::Svn => self
                .svn(&["log", "-l", &count])
                .await
                .ok()
                .filter(ProcessResult::successful)
                .map(|result| svn_log_subjects(&result.output()))
                .unwrap_or_default(),
        }
    }

    /// The diff of the given files against the last commit, each file's part on its own; files not
    /// under version control yet are shown whole.
    pub async fn diffs(&self, entries: &[Entry]) -> Vec<(String, String)> {
        let mut diffs = Vec::new();

        for entry in entries {
            let diff = if entry.status == status::UNTRACKED {
                untracked_diff(&self.root, &entry.path).await
            } else {
                let mut paths = vec![entry.path.as_str()];
                paths.extend(entry.from.as_deref());

                let result = match self.vcs {
                    Vcs::Git => {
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
                        ];
                        arguments.extend(paths);
                        self.git(&arguments).await
                    }
                    Vcs::Svn => {
                        let targets: Vec<String> = paths.iter().map(|path| svn_target(path)).collect();
                        let mut arguments = vec!["diff", "--"];
                        arguments.extend(targets.iter().map(String::as_str));
                        self.svn(&arguments).await
                    }
                };

                result
                    .ok()
                    .filter(ProcessResult::successful)
                    .map(|result| result.output().into_owned())
                    .unwrap_or_default()
            };

            diffs.push((entry.path.clone(), diff));
        }

        diffs
    }

    /// Commits exactly the given files with the message, and returns the new revision: a short
    /// commit hash in git, `r42` in SVN. In SVN this already publishes them.
    pub async fn commit(&self, entries: &[Entry], message: &str) -> Result<String, Unpublished> {
        match self.vcs {
            Vcs::Git => self
                .git_commit(entries, message)
                .await
                .map_err(|error| Unpublished { error, behind: false }),
            Vcs::Svn => self.svn_commit(entries, message).await,
        }
    }

    async fn git_commit(&self, entries: &[Entry], message: &str) -> Result<String, String> {
        let mut paths: Vec<&str> = Vec::new();
        for entry in entries {
            paths.push(&entry.path);
            paths.extend(entry.from.as_deref());
        }

        let pathspec = TempFile::new(paths.join("\0").into_bytes()).await?;
        let from_file = format!("--pathspec-from-file={}", pathspec.path());

        self.git(&["--literal-pathspecs", "add", "--all", &from_file, "--pathspec-file-nul"])
            .await
            .map_err(|error| error.to_string())
            .and_then(failure)?;

        let committed = Process::new([
            "git",
            "--literal-pathspecs",
            "commit",
            "--file=-",
            // Keeps lines that start with `#`, such as an issue number at the start of the subject.
            "--cleanup=whitespace",
            &from_file,
            "--pathspec-file-nul",
        ])
        .path(&self.root)
        .envs(QUIET_GIT)
        .input(message.as_bytes().to_vec())
        .timeout(5.minutes())
        .run()
        .await
        .map_err(|error| error.to_string())?;
        failure(committed)?;

        self.git_output(&["rev-parse", "--short", "HEAD"])
            .await
            .map_err(|error| error.to_string())
    }

    async fn svn_commit(&self, entries: &[Entry], message: &str) -> Result<String, Unpublished> {
        let unpublished = |error: String| Unpublished { error, behind: false };
        let targets = |entries: &mut dyn Iterator<Item = &Entry>| -> String {
            entries
                .map(|entry| svn_target(&entry.path))
                .collect::<Vec<_>>()
                .join("\n")
        };

        let to_add = targets(&mut entries.iter().filter(|entry| entry.status == status::UNTRACKED));
        let to_delete = targets(&mut entries.iter().filter(|entry| entry.status == status::DELETED));

        for (subcommand, targets) in [("add", to_add), ("delete", to_delete)] {
            if targets.is_empty() {
                continue;
            }

            let file = TempFile::new(targets.into_bytes()).await.map_err(unpublished)?;
            let mut arguments = vec![subcommand, "--targets", file.path()];
            if subcommand == "add" {
                arguments.push("--parents");
            }

            self.svn(&arguments)
                .await
                .map_err(|error| unpublished(error.to_string()))
                .and_then(|result| failure(result).map_err(unpublished))?;
        }

        // Each target is committed alone, so a ticked folder doesn't take the unticked files in it
        // along. A folder that was just added brings what `svn add` added inside it.
        let added_folders: Vec<String> = entries
            .iter()
            .filter(|entry| entry.status == status::UNTRACKED && Path::new(&self.root).join(&entry.path).is_dir())
            .map(|entry| format!("{}/", entry.path))
            .collect();
        let mut committed: Vec<Entry> = entries.to_vec();
        if !added_folders.is_empty() {
            let inside = self.entries().await.map_err(|error| unpublished(error.to_string()))?;
            committed.extend(inside.into_iter().filter(|entry| {
                entry.status == status::ADDED && added_folders.iter().any(|folder| entry.path.starts_with(folder))
            }));
        }

        let targets = TempFile::new(targets(&mut committed.iter()).into_bytes())
            .await
            .map_err(unpublished)?;
        let message = TempFile::new(message.as_bytes().to_vec()).await.map_err(unpublished)?;
        let result = self
            .svn(&[
                "commit",
                "--depth",
                "empty",
                "--targets",
                targets.path(),
                "--file",
                message.path(),
            ])
            .await
            .map_err(|error| unpublished(error.to_string()))?;

        if !result.successful() {
            let error = process_error(&result);

            return Err(Unpublished {
                behind: svn_out_of_date(&error),
                error,
            });
        }

        committed_revision(&result.output())
            .map(|revision| format!("r{revision}"))
            .ok_or_else(|| unpublished("SVN didn't say which revision it committed.".to_owned()))
    }

    /// Pushes the current branch to its upstream, or to `origin` under its own name, which then
    /// becomes its upstream. Returns where it went, such as `origin/dev`.
    pub async fn push(&self) -> Result<String, Unpublished> {
        let unpublished = |error: String| Unpublished { error, behind: false };
        let branch = self
            .current_branch()
            .await
            .ok_or_else(|| unpublished("The Project is on a detached HEAD.".to_owned()))?;

        let (remote, arguments) = match self.upstream(&branch).await {
            Some((remote, merge)) => (
                format!("{remote}/{}", merge.trim_start_matches("refs/heads/")),
                vec!["push".to_owned(), remote, format!("HEAD:{merge}")],
            ),
            None => {
                if self.git_output(&["remote", "get-url", "origin"]).await.is_err() {
                    return Err(unpublished(format!(
                        "The branch {branch} has no upstream, and the Project has no remote called origin to push it to."
                    )));
                }

                (
                    format!("origin/{branch}"),
                    vec![
                        "push".to_owned(),
                        "--set-upstream".to_owned(),
                        "origin".to_owned(),
                        branch.clone(),
                    ],
                )
            }
        };

        let arguments: Vec<&str> = arguments.iter().map(String::as_str).collect();
        let result = self
            .git(&arguments)
            .await
            .map_err(|error| unpublished(error.to_string()))?;

        if result.successful() {
            return Ok(remote);
        }

        let error = process_error(&result);

        Err(Unpublished {
            behind: git_rejected(&error),
            error,
        })
    }

    /// The remote and the branch on it that `branch` tracks, if it tracks one.
    async fn upstream(&self, branch: &str) -> Option<(String, String)> {
        let remote = self
            .git_output(&["config", &format!("branch.{branch}.remote")])
            .await
            .ok()?;
        let merge = self
            .git_output(&["config", &format!("branch.{branch}.merge")])
            .await
            .ok()?;

        (!remote.is_empty() && remote != "." && !merge.is_empty()).then_some((remote, merge))
    }

    /// Brings the working copy level with its remote: git rebases the branch onto it, SVN updates.
    /// Conflicts are left in place.
    pub async fn pull(&self) -> laravel::Result<Result<Pulled, String>> {
        match self.vcs {
            Vcs::Git => {
                let Some(branch) = self.current_branch().await else {
                    return Ok(Err("The Project is on a detached HEAD.".to_owned()));
                };
                let mut arguments = vec!["pull".to_owned(), "--rebase".to_owned(), "--autostash".to_owned()];
                if self.upstream(&branch).await.is_none() {
                    arguments.extend(["origin".to_owned(), branch]);
                }

                let arguments: Vec<&str> = arguments.iter().map(String::as_str).collect();
                let result = self.git(&arguments).await?;

                if result.successful() {
                    return Ok(Ok(Pulled::Clean));
                }

                let conflicts = self
                    .git_output(&["-c", "core.quotePath=false", "diff", "--name-only", "--diff-filter=U"])
                    .await
                    .unwrap_or_default();

                Ok(if conflicts.is_empty() {
                    Err(process_error(&result))
                } else {
                    Ok(Pulled::Conflicts(conflicts.lines().map(str::to_owned).collect()))
                })
            }
            Vcs::Svn => {
                let result = self.svn(&["update", "--accept", "postpone"]).await?;

                if !result.successful() {
                    return Ok(Err(process_error(&result)));
                }

                let conflicts: Vec<String> = self
                    .entries()
                    .await?
                    .into_iter()
                    .filter(|entry| entry.status == status::CONFLICTED)
                    .map(|entry| entry.path)
                    .collect();

                Ok(Ok(if conflicts.is_empty() {
                    Pulled::Clean
                } else {
                    Pulled::Conflicts(conflicts)
                }))
            }
        }
    }

    async fn git(&self, arguments: &[&str]) -> laravel::Result<ProcessResult> {
        let command: Vec<&str> = std::iter::once("git").chain(arguments.iter().copied()).collect();

        Process::new(command)
            .path(&self.root)
            .envs(QUIET_GIT)
            .timeout(5.minutes())
            .run()
            .await
    }

    async fn git_output(&self, arguments: &[&str]) -> laravel::Result<String> {
        let result = self.git(arguments).await?.ensure_successful()?;

        Ok(result.output().trim().to_owned())
    }

    async fn svn(&self, arguments: &[&str]) -> laravel::Result<ProcessResult> {
        let config = laravel::config();
        let loom = config.section::<Loom>();
        let mut command: Vec<&str> = vec![&loom.svn_bin];
        command.extend(loom.svn_script.as_deref());
        command.push("--non-interactive");
        command.extend(arguments);

        Process::new(command).path(&self.root).timeout(5.minutes()).run().await
    }
}

/// git never asks for a password or opens an editor while Loom waits on it.
const QUIET_GIT: [(&str, &str); 3] = [
    ("GIT_TERMINAL_PROMPT", "0"),
    ("GIT_EDITOR", "true"),
    ("GCM_INTERACTIVE", "never"),
];

fn failure(result: ProcessResult) -> Result<(), String> {
    if result.successful() {
        Ok(())
    } else {
        Err(process_error(&result))
    }
}

/// What a failed command said, preferring its errors.
fn process_error(result: &ProcessResult) -> String {
    let errors = result.error_output();
    let said = if errors.trim().is_empty() {
        result.output()
    } else {
        errors
    };

    said.trim().to_owned()
}

/// A file Loom hands a command, removed once it is dropped.
struct TempFile(std::path::PathBuf);

impl TempFile {
    async fn new(contents: Vec<u8>) -> Result<Self, String> {
        let path = std::env::temp_dir().join(format!("loom-commit-{}", laravel::str::random(12)));
        tokio::fs::write(&path, contents)
            .await
            .map_err(|error| error.to_string())?;

        Ok(Self(path))
    }

    fn path(&self) -> &str {
        self.0.to_str().unwrap_or_default()
    }
}

impl Drop for TempFile {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

/// A file that isn't under version control yet, as a diff that adds it whole.
async fn untracked_diff(root: &str, path: &str) -> String {
    let full = Path::new(root).join(path);

    if full.is_dir() {
        return format!("New folder {path}\n");
    }

    match tokio::fs::read(&full).await {
        Ok(bytes) => match String::from_utf8(bytes) {
            Ok(text) => {
                let lines: String = text.lines().map(|line| format!("+{line}\n")).collect();
                format!("New file {path}\n{lines}")
            }
            Err(_) => format!("New binary file {path}\n"),
        },
        Err(_) => String::new(),
    }
}

/// `git status --porcelain=v1 -z`: each entry is `XY path`, and a rename or copy is followed by
/// the path it came from.
fn git_entries(output: &str) -> Vec<Entry> {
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
            ('?', _) => status::UNTRACKED,
            ('U', _) | (_, 'U') | ('A', 'A') | ('D', 'D') => status::CONFLICTED,
            ('D', _) | (_, 'D') => status::DELETED,
            ('R', _) => status::RENAMED,
            ('A' | 'C', _) => status::ADDED,
            _ => status::MODIFIED,
        };

        entries.push(Entry {
            path: path.to_owned(),
            from: if status == status::RENAMED { from } else { None },
            status,
        });
    }

    entries
}

/// `svn status`: seven columns of codes, a space, then the path. Lines that aren't an entry, such
/// as a tree conflict's description, are skipped.
fn svn_entries(output: &str) -> Vec<Entry> {
    output
        .lines()
        .filter_map(|line| {
            let codes: Vec<char> = line.chars().take(8).collect();
            let path = line.get(8..)?.trim_end();

            if codes.len() < 8 || path.is_empty() || codes[7] != ' ' {
                return None;
            }

            let status = match (codes[0], codes[1], codes[6]) {
                ('C', ..) | (_, 'C', _) | (.., 'C') | ('~', ..) => status::CONFLICTED,
                ('?', ..) => status::UNTRACKED,
                ('A', ..) => status::ADDED,
                ('D' | '!', ..) => status::DELETED,
                ('M' | 'R', ..) | (_, 'M', _) => status::MODIFIED,
                _ => return None,
            };

            Some(Entry {
                path: path.replace('\\', "/"),
                from: None,
                status,
            })
        })
        .collect()
}

/// The first line of each message `svn log` printed, newest first.
fn svn_log_subjects(log: &str) -> Vec<String> {
    let separator = |line: &str| line.len() >= 20 && line.chars().all(|character| character == '-');
    let mut subjects = Vec::new();
    let mut lines = log.lines().peekable();

    while let Some(line) = lines.next() {
        if !separator(line) || lines.peek().is_none() {
            continue;
        }

        // The header names the revision and author; the message follows after one empty line.
        let _header = lines.next();
        let _empty = lines.next();

        if let Some(subject) = lines.next().filter(|line| !separator(line))
            && !subject.trim().is_empty()
        {
            subjects.push(subject.trim().to_owned());
        }
    }

    subjects
}

/// The number in SVN's `Committed revision 42.`
fn committed_revision(output: &str) -> Option<u64> {
    output.lines().find_map(|line| {
        line.trim()
            .strip_prefix("Committed revision ")?
            .trim_end_matches('.')
            .parse()
            .ok()
    })
}

/// A path as an SVN target. One with an `@` in it needs a trailing `@`, or SVN reads what follows
/// as a revision.
fn svn_target(path: &str) -> String {
    if path.contains('@') {
        format!("{path}@")
    } else {
        path.to_owned()
    }
}

/// Whether SVN refused a commit because the working copy is behind the repository.
fn svn_out_of_date(error: &str) -> bool {
    let error = error.to_lowercase();

    ["e155011", "e160024", "e160028", "e170004", "out of date", "out-of-date"]
        .iter()
        .any(|sign| error.contains(sign))
}

/// Whether git refused a push because the remote has commits the branch doesn't.
fn git_rejected(error: &str) -> bool {
    ["[rejected]", "non-fast-forward", "fetch first"]
        .iter()
        .any(|sign| error.contains(sign))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn git_status_names_each_file_and_where_a_rename_came_from() {
        let output = " M src/main.rs\0?? notes/new file.md\0R  src/new.rs\0src/old.rs\0 D gone.txt\0UU both.rs\0";

        assert_eq!(
            git_entries(output),
            [
                Entry {
                    path: "src/main.rs".into(),
                    from: None,
                    status: status::MODIFIED
                },
                Entry {
                    path: "notes/new file.md".into(),
                    from: None,
                    status: status::UNTRACKED
                },
                Entry {
                    path: "src/new.rs".into(),
                    from: Some("src/old.rs".into()),
                    status: status::RENAMED
                },
                Entry {
                    path: "gone.txt".into(),
                    from: None,
                    status: status::DELETED
                },
                Entry {
                    path: "both.rs".into(),
                    from: None,
                    status: status::CONFLICTED
                },
            ]
        );
    }

    #[test]
    fn svn_status_reads_the_code_columns_and_skips_what_isnt_an_entry() {
        let output = "M       src\\main.c\n?       notes.txt\n!       gone.c\n M      props.c\nA  +    copied.c\n      C tree.c\n      >   local file edit, incoming file delete\nX       vendor\nC       clash.c\n";

        let entries: Vec<(String, &str)> = svn_entries(output)
            .into_iter()
            .map(|entry| (entry.path, entry.status))
            .collect();

        assert_eq!(
            entries,
            [
                ("src/main.c".to_owned(), status::MODIFIED),
                ("notes.txt".to_owned(), status::UNTRACKED),
                ("gone.c".to_owned(), status::DELETED),
                ("props.c".to_owned(), status::MODIFIED),
                ("copied.c".to_owned(), status::ADDED),
                ("tree.c".to_owned(), status::CONFLICTED),
                ("clash.c".to_owned(), status::CONFLICTED),
            ]
        );
    }

    #[test]
    fn svn_log_gives_the_first_line_of_each_message() {
        let log = "------------------------------------------------------------------------\nr12 | ana | 2026-12-01 10:00:00 +0100 (Tue, 01 Dec 2026) | 2 lines\n\nABC-12: fix the parser\nIt dropped quotes.\n------------------------------------------------------------------------\nr11 | ben | 2026-11-30 09:00:00 +0100 (Mon, 30 Nov 2026) | 1 line\n\nABC-11: add logging\n------------------------------------------------------------------------\n";

        assert_eq!(svn_log_subjects(log), ["ABC-12: fix the parser", "ABC-11: add logging"]);
    }

    #[test]
    fn reads_the_revision_svn_committed() {
        assert_eq!(
            committed_revision(
                "Sending        a.c\nTransmitting file data .done\nCommitting transaction...\nCommitted revision 42.\n"
            ),
            Some(42)
        );
        assert_eq!(committed_revision("nothing"), None);
    }

    #[test]
    fn tells_a_remote_that_moved_ahead_from_other_failures() {
        assert!(git_rejected(" ! [rejected]        dev -> dev (fetch first)"));
        assert!(!git_rejected(
            "fatal: Authentication failed for 'https://example.test/'"
        ));
        assert!(svn_out_of_date("svn: E155011: File '/trunk/a.c' is out of date"));
        assert!(!svn_out_of_date("svn: E170013: Unable to connect to a repository"));
    }

    #[test]
    fn an_at_sign_in_an_svn_path_is_escaped() {
        assert_eq!(svn_target("a@b.txt"), "a@b.txt@");
        assert_eq!(svn_target("plain.txt"), "plain.txt");
    }
}
