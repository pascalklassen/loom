//! The Project's own checkout as a Chat's Commit and a Pull see it: a git repository or an SVN
//! working copy, driven with the user's own credentials and never prompting for them (ADR 0008).

mod git;
mod svn;

use std::path::Path;

use laravel::process::ProcessResult;
use serde::Serialize;

pub use git::GitCopy;
pub use svn::SvnCopy;

use crate::factory::git::Author;
use crate::factory::github::Identity;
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

/// Where the working copy stands against its remote, as the Project page shows it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Standing {
    pub vcs: Vcs,
    /// git's current branch, or where in the SVN repository the working copy is.
    pub branch: Option<String>,
    /// What the git branch tracks, such as `origin/main`.
    pub upstream: Option<String>,
    /// The commits the git branch lacks, or the paths out of date in SVN.
    pub behind: Option<u64>,
    /// The commits the git branch has that its upstream doesn't.
    pub ahead: Option<u64>,
    /// Why Loom couldn't ask the remote just now, so the counts are what it knew before.
    pub error: Option<String>,
}

/// The Project's folder as a git repository or an SVN working copy. Each does every step its own
/// way; pushing is git's alone, since an SVN commit already publishes.
pub enum WorkingCopy {
    Git(GitCopy),
    Svn(SvnCopy),
}

impl WorkingCopy {
    /// The version control the folder is under, if any.
    pub fn of(folder: &str) -> Option<Self> {
        let root = folder.to_owned();

        Some(match folders::version_control(Path::new(folder))? {
            Vcs::Git => Self::Git(GitCopy { root }),
            Vcs::Svn => Self::Svn(SvnCopy { root }),
        })
    }

    pub fn vcs(&self) -> Vcs {
        match self {
            Self::Git(_) => Vcs::Git,
            Self::Svn(_) => Vcs::Svn,
        }
    }

    /// Why Loom can't commit here at all, such as a missing command-line client or a rebase under way.
    pub async fn refused(&self) -> Option<String> {
        match self {
            Self::Git(git) => git.refused().await,
            Self::Svn(svn) => svn.refused().await,
        }
    }

    /// Every file that is changed, added, deleted or untracked, leaving out what is ignored.
    pub async fn entries(&self) -> laravel::Result<Vec<Entry>> {
        match self {
            Self::Git(git) => git.entries().await,
            Self::Svn(svn) => svn.entries().await,
        }
    }

    /// The branch the working copy is on: git's current branch, or where in the SVN repository it is.
    pub async fn branch(&self) -> Option<String> {
        match self {
            Self::Git(git) => git.current_branch().await,
            Self::Svn(svn) => svn.branch().await,
        }
    }

    /// The subject lines of the latest commits, newest first, to draft a message in their style.
    pub async fn recent_subjects(&self, count: usize) -> Vec<String> {
        match self {
            Self::Git(git) => git.recent_subjects(count).await,
            Self::Svn(svn) => svn.recent_subjects(count).await,
        }
    }

    /// The diff of the given files against the last commit, each file's part on its own; files not
    /// under version control yet are shown whole.
    pub async fn diffs(&self, entries: &[Entry]) -> Vec<(String, String)> {
        match self {
            Self::Git(git) => git.diffs(entries).await,
            Self::Svn(svn) => svn.diffs(entries).await,
        }
    }

    /// Commits exactly the given files with the message, and returns the new revision: a short
    /// commit hash in git, `r42` in SVN. In SVN this already publishes them, under the server's
    /// own svn credentials, whoever `author` is.
    pub async fn commit(&self, author: &Author, entries: &[Entry], message: &str) -> Result<String, Unpublished> {
        match self {
            Self::Git(copy) => copy.commit(author, entries, message).await.map_err(Unpublished::failed),
            Self::Svn(svn) => svn.commit(entries, message).await,
        }
    }

    /// Asks the remote what is new and says how far the working copy is behind and ahead of it.
    pub async fn standing(&self, identity: &Identity) -> Standing {
        match self {
            Self::Git(git) => git.standing(identity).await,
            Self::Svn(svn) => svn.standing().await,
        }
    }

    /// Brings the working copy level with its remote: git rebases the branch onto it, SVN updates.
    /// Conflicts are left in place.
    pub async fn pull(&self, identity: &Identity) -> Result<Pulled, String> {
        match self {
            Self::Git(git) => git.pull(identity).await,
            Self::Svn(svn) => svn.update().await,
        }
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

/// The output of a command that succeeded, or nothing.
fn output_of(result: laravel::Result<ProcessResult>) -> Option<String> {
    result
        .ok()
        .filter(ProcessResult::successful)
        .map(|result| result.output().into_owned())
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

#[cfg(test)]
fn entry(path: &str, status: Status) -> Entry {
    Entry {
        path: path.into(),
        from: None,
        status,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_missing_file_shows_as_deleted() {
        assert_eq!(serde_json::to_value(Status::Missing).unwrap(), "deleted");
    }
}
