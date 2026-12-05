//! The Project's own checkout as a Chat's Commit and Pull see it: a git repository or an SVN
//! working copy, driven with the user's own credentials and never prompting for them (ADR 0008).

use std::path::Path;

use laravel::prelude::*;
use laravel::process::{Process, ProcessResult};
use serde::Serialize;

use super::git;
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
    pub status: Status,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Status {
    Modified,
    Added,
    /// Deleted, and already known to be.
    Deleted,
    /// Gone from the folder, but SVN hasn't been told to delete it yet.
    #[serde(rename = "deleted")]
    Missing,
    Renamed,
    /// Not under version control yet.
    Untracked,
    Conflicted,
}

impl Status {
    /// How the status reads in the drafter's list of files.
    pub fn name(self) -> &'static str {
        match self {
            Self::Modified => "modified",
            Self::Added => "added",
            Self::Deleted | Self::Missing => "deleted",
            Self::Renamed => "renamed",
            Self::Untracked => "untracked",
            Self::Conflicted => "conflicted",
        }
    }
}

/// Why a Commit's work isn't published yet, and whether a Pull would help.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Unpublished {
    pub error: String,
    /// The remote has moved ahead of the working copy.
    pub behind: bool,
}

impl Unpublished {
    fn failed(error: impl Into<String>) -> Self {
        Self {
            error: error.into(),
            behind: false,
        }
    }
}

/// What a Pull left behind.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Pulled {
    Clean,
    /// The files left in conflict by the rebase or update, for the Chat to resolve.
    Conflicts(Vec<String>),
    /// The rebase went through, but the user's uncommitted edits, stashed for it, conflicted when
    /// they came back. git keeps them in the stash.
    StashConflicts(Vec<String>),
}

/// What the current git branch tracks.
enum Upstream {
    /// A branch on a remote, such as `origin` and `refs/heads/dev`.
    Remote(String, String),
    /// Another branch of the same repository, which a push can't go to.
    Local,
    None,
}

pub struct WorkingCopy {
    pub vcs: Vcs,
    pub root: String,
}

impl WorkingCopy {
    /// The version control the folder is under, if any.
    pub fn of(folder: &str) -> Option<Self> {
        Some(Self {
            vcs: folders::version_control(Path::new(folder))?,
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
            Vcs::Svn => match self.conflicted().await {
                Ok(conflicted) if conflicted.is_empty() => None,
                Ok(conflicted) => Some(format!(
                    "The working copy has conflicts in {}. Resolve them first.",
                    conflicted.join(", ")
                )),
                Err(error) => Some(error.to_string()),
            },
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
                let root = Path::new(&self.root);

                Ok(paired_renames(svn_entries(&result.output()), |path| {
                    root.join(path).is_file()
                }))
            }
        }
    }

    /// The files in conflict.
    async fn conflicted(&self) -> laravel::Result<Vec<String>> {
        Ok(self
            .entries()
            .await?
            .into_iter()
            .filter(|entry| entry.status == Status::Conflicted)
            .map(|entry| entry.path)
            .collect())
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
            // An SVN rename is still a missing file and a new one until Loom moves it.
            let diff = if entry.status == Status::Untracked || (self.vcs == Vcs::Svn && entry.status == Status::Renamed)
            {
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
            Vcs::Git => self.git_commit(entries, message).await.map_err(Unpublished::failed),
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

        let committed = git::run_with_input(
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

        self.git_output(&["rev-parse", "--short", "HEAD"])
            .await
            .map_err(|error| error.to_string())
    }

    async fn svn_commit(&self, entries: &[Entry], message: &str) -> Result<String, Unpublished> {
        let of = |status: Status| entries.iter().filter(move |entry| entry.status == status);

        self.svn_each("add", &["--parents"], of(Status::Untracked)).await?;
        self.svn_each("delete", &[], of(Status::Missing)).await?;

        for entry in of(Status::Renamed) {
            if let Some(from) = &entry.from {
                self.svn_move(from, &entry.path).await.map_err(Unpublished::failed)?;
            }
        }

        // Each target is committed alone, so a ticked folder doesn't take the unticked files in it
        // along. A folder that was just added brings what `svn add` added inside it.
        let added_folders: Vec<String> = of(Status::Untracked)
            .filter(|entry| Path::new(&self.root).join(&entry.path).is_dir())
            .map(|entry| format!("{}/", entry.path))
            .collect();
        let mut committed: Vec<&str> = Vec::new();
        for entry in entries {
            committed.push(&entry.path);
            committed.extend(entry.from.as_deref());
        }

        // So do the folders `--parents` added above a new or moved file.
        let added_above = |path: &str| {
            committed
                .iter()
                .any(|committed| committed.starts_with(&format!("{path}/")))
        };
        let grew = of(Status::Untracked).next().is_some() || of(Status::Renamed).next().is_some();
        let now = if grew {
            self.entries()
                .await
                .map_err(|error| Unpublished::failed(error.to_string()))?
        } else {
            Vec::new()
        };
        let added: Vec<&str> = now
            .iter()
            .filter(|entry| entry.status == Status::Added && !committed.contains(&entry.path.as_str()))
            .filter(|entry| {
                added_folders.iter().any(|folder| entry.path.starts_with(folder)) || added_above(&entry.path)
            })
            .map(|entry| entry.path.as_str())
            .collect();
        committed.extend(added);

        let targets = TempFile::new(svn_targets(committed.into_iter()).into_bytes())
            .await
            .map_err(Unpublished::failed)?;
        let message = TempFile::new(message.as_bytes().to_vec())
            .await
            .map_err(Unpublished::failed)?;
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
            .map_err(|error| Unpublished::failed(error.to_string()))?;

        if !result.successful() {
            let error = process_error(&result);

            return Err(Unpublished {
                behind: svn_out_of_date(&error),
                error,
            });
        }

        committed_revision(&result.output())
            .map(|revision| format!("r{revision}"))
            .ok_or_else(|| Unpublished::failed("SVN didn't say which revision it committed."))
    }

    /// Runs an SVN subcommand on every one of the entries, if there are any.
    async fn svn_each<'a>(
        &self,
        subcommand: &str,
        options: &[&str],
        entries: impl Iterator<Item = &'a Entry>,
    ) -> Result<(), Unpublished> {
        let targets = svn_targets(entries.map(|entry| entry.path.as_str()));
        if targets.is_empty() {
            return Ok(());
        }

        let file = TempFile::new(targets.into_bytes()).await.map_err(Unpublished::failed)?;
        let mut arguments = vec![subcommand, "--targets", file.path()];
        arguments.extend(options);

        self.svn(&arguments)
            .await
            .map_err(|error| Unpublished::failed(error.to_string()))
            .and_then(|result| failure(result).map_err(Unpublished::failed))
    }

    /// Records a file someone moved without telling SVN as a move, so it keeps its history. SVN
    /// moves only a file it can see where it was, so the moved file steps aside while SVN restores
    /// the old one and moves it, and then takes its place again.
    async fn svn_move(&self, from: &str, to: &str) -> Result<(), String> {
        let root = Path::new(&self.root);
        let moved = root.join(to);
        let aside = root.join(format!("{to}.loom-moving"));

        tokio::fs::rename(&moved, &aside)
            .await
            .map_err(|error| format!("Loom couldn't move {to} aside to record its move: {error}"))?;

        let recorded = async {
            failure(
                self.svn(&["revert", "--", &svn_target(from)])
                    .await
                    .map_err(|e| e.to_string())?,
            )?;
            failure(
                self.svn(&["move", "--parents", "--", &svn_target(from), &svn_target(to)])
                    .await
                    .map_err(|e| e.to_string())?,
            )
        }
        .await;

        if recorded.is_err() {
            // Back as it was: the old file gone again, the moved one where the user put it.
            let _ = self.svn(&["revert", "--", &svn_target(to)]).await;
            let _ = tokio::fs::remove_file(root.join(from)).await;
        }

        let _ = tokio::fs::remove_file(&moved).await;
        tokio::fs::rename(&aside, &moved)
            .await
            .map_err(|error| format!("Loom couldn't put {to} back after recording its move: {error}"))?;

        recorded
    }

    /// Pushes the current branch to its upstream, or else to `origin` under its own name, which
    /// then becomes its upstream unless it tracks a branch of its own repository. Returns where it
    /// went, such as `origin/dev`.
    pub async fn push(&self) -> Result<String, Unpublished> {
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
                if self.git_output(&["remote", "get-url", "origin"]).await.is_err() {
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
        let result = self
            .git(&arguments)
            .await
            .map_err(|error| Unpublished::failed(error.to_string()))?;

        if result.successful() {
            return Ok(remote);
        }

        let error = process_error(&result);

        Err(Unpublished {
            behind: git_rejected(&error),
            error,
        })
    }

    async fn upstream(&self, branch: &str) -> Upstream {
        let setting = async |name: &str| {
            self.git_output(&["config", &format!("branch.{branch}.{name}")])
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

    /// Brings the working copy level with its remote: git rebases the branch onto it, SVN updates.
    /// Conflicts are left in place.
    pub async fn pull(&self) -> Result<Pulled, String> {
        match self.vcs {
            Vcs::Git => self.git_pull().await,
            Vcs::Svn => {
                let result = self
                    .svn(&["update", "--accept", "postpone"])
                    .await
                    .map_err(|error| error.to_string())?;
                failure(result)?;

                let conflicts = self.conflicted().await.map_err(|error| error.to_string())?;

                Ok(if conflicts.is_empty() {
                    Pulled::Clean
                } else {
                    Pulled::Conflicts(conflicts)
                })
            }
        }
    }

    async fn git_pull(&self) -> Result<Pulled, String> {
        let branch = self
            .current_branch()
            .await
            .ok_or_else(|| "The Project is on a detached HEAD.".to_owned())?;

        // The user's unticked edits are stashed for the rebase and come back after it.
        let mut arguments = vec!["pull".to_owned(), "--rebase".to_owned(), "--autostash".to_owned()];
        if !matches!(self.upstream(&branch).await, Upstream::Remote(..)) {
            arguments.extend(["origin".to_owned(), branch]);
        }

        let arguments: Vec<&str> = arguments.iter().map(String::as_str).collect();
        let result = self.git(&arguments).await.map_err(|error| error.to_string())?;
        let conflicts: Vec<String> = self
            .git_output(&["-c", "core.quotePath=false", "diff", "--name-only", "--diff-filter=U"])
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

    async fn git(&self, arguments: &[&str]) -> laravel::Result<ProcessResult> {
        git::run(&self.root, arguments).await
    }

    async fn git_output(&self, arguments: &[&str]) -> laravel::Result<String> {
        git::output(&self.root, arguments).await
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
                ('C', ..) | (_, 'C', _) | (.., 'C') | ('~', ..) => Status::Conflicted,
                ('?', ..) => Status::Untracked,
                ('A', ..) => Status::Added,
                ('D', ..) => Status::Deleted,
                ('!', ..) => Status::Missing,
                ('M' | 'R', ..) | (_, 'M', _) => Status::Modified,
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

/// SVN sees a file moved without its knowledge as a missing file and a new one. Where exactly one
/// missing file and exactly one new file share a name, they are taken to be one file renamed.
fn paired_renames(entries: Vec<Entry>, is_file: impl Fn(&str) -> bool) -> Vec<Entry> {
    let name = |path: &str| path.rsplit('/').next().unwrap_or(path).to_owned();
    let count = |status: Status, file_name: &str| {
        entries
            .iter()
            .filter(|entry| entry.status == status && name(&entry.path) == file_name)
            .count()
    };
    let pairs: Vec<(String, String)> = entries
        .iter()
        .filter(|entry| entry.status == Status::Missing)
        .filter_map(|missing| {
            let file_name = name(&missing.path);
            let new = entries.iter().find(|entry| {
                entry.status == Status::Untracked && name(&entry.path) == file_name && is_file(&entry.path)
            })?;

            (count(Status::Missing, &file_name) == 1 && count(Status::Untracked, &file_name) == 1)
                .then(|| (missing.path.clone(), new.path.clone()))
        })
        .collect();

    entries
        .into_iter()
        .filter(|entry| !pairs.iter().any(|(from, _)| *from == entry.path))
        .map(|entry| match pairs.iter().find(|(_, to)| *to == entry.path) {
            Some((from, _)) => Entry {
                from: Some(from.clone()),
                status: Status::Renamed,
                ..entry
            },
            None => entry,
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

/// The contents of a `--targets` file: one target a line.
fn svn_targets<'a>(paths: impl Iterator<Item = &'a str>) -> String {
    paths.map(svn_target).collect::<Vec<_>>().join("\n")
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

    fn entry(path: &str, status: Status) -> Entry {
        Entry {
            path: path.into(),
            from: None,
            status,
        }
    }

    #[test]
    fn git_status_names_each_file_and_where_a_rename_came_from() {
        let output = " M src/main.rs\0?? notes/new file.md\0R  src/new.rs\0src/old.rs\0 D gone.txt\0UU both.rs\0";

        assert_eq!(
            git_entries(output),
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
    fn svn_status_reads_the_code_columns_and_skips_what_isnt_an_entry() {
        let output = "M       src\\main.c\n?       notes.txt\n!       gone.c\nD       removed.c\n M      props.c\nA  +    copied.c\n      C tree.c\n      >   local file edit, incoming file delete\nX       vendor\nC       clash.c\n";

        assert_eq!(
            svn_entries(output),
            [
                entry("src/main.c", Status::Modified),
                entry("notes.txt", Status::Untracked),
                entry("gone.c", Status::Missing),
                entry("removed.c", Status::Deleted),
                entry("props.c", Status::Modified),
                entry("copied.c", Status::Added),
                entry("tree.c", Status::Conflicted),
                entry("clash.c", Status::Conflicted),
            ]
        );
    }

    #[test]
    fn a_missing_file_and_a_new_one_of_the_same_name_are_one_rename() {
        let entries = vec![
            entry("src/parser.c", Status::Missing),
            entry("lib/parser.c", Status::Untracked),
            entry("a/twice.c", Status::Missing),
            entry("b/twice.c", Status::Untracked),
            entry("c/twice.c", Status::Untracked),
            entry("old/folder", Status::Missing),
            entry("new/folder", Status::Untracked),
        ];

        let paired = paired_renames(entries, |path| path != "new/folder");

        assert_eq!(
            paired,
            [
                Entry {
                    from: Some("src/parser.c".into()),
                    ..entry("lib/parser.c", Status::Renamed)
                },
                entry("a/twice.c", Status::Missing),
                entry("b/twice.c", Status::Untracked),
                entry("c/twice.c", Status::Untracked),
                entry("old/folder", Status::Missing),
                entry("new/folder", Status::Untracked),
            ]
        );
    }

    #[test]
    fn a_missing_file_shows_as_deleted() {
        assert_eq!(serde_json::to_value(Status::Missing).unwrap(), "deleted");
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
