//! A Chat's Project as an SVN working copy: tells SVN about new, missing and moved files, commits
//! each ticked path on its own, which publishes it, and pulls by updating.

use std::path::Path;

use laravel::prelude::*;
use laravel::process::{Process, ProcessResult};

use super::{
    Entry, Pulled, Standing, Status, TempFile, Unpublished, Vcs, failure, output_of, process_error, untracked_diff,
};
use crate::config::loom::Loom;

pub struct SvnCopy {
    pub(super) root: String,
}

impl SvnCopy {
    pub(super) async fn refused(&self) -> Option<String> {
        if !self
            .run(&["--version", "--quiet"])
            .await
            .is_ok_and(|result| result.successful())
        {
            return Some(
                "Install SVN's command-line client to commit from Loom. TortoiseSVN includes it when you choose its \
                 command line client tools."
                    .to_owned(),
            );
        }

        match self.conflicted().await {
            Ok(conflicted) if conflicted.is_empty() => None,
            Ok(conflicted) => Some(format!(
                "The working copy has conflicts in {}. Resolve them first.",
                conflicted.join(", ")
            )),
            Err(error) => Some(error.to_string()),
        }
    }

    /// What `svn status` lists, with a file moved without SVN knowing taken as one rename.
    pub(super) async fn entries(&self) -> laravel::Result<Vec<Entry>> {
        let result = self.run(&["status"]).await?.ensure_successful()?;
        let root = Path::new(&self.root);

        Ok(paired_renames(entries(&result.output()), |path| {
            root.join(path).is_file()
        }))
    }

    async fn conflicted(&self) -> laravel::Result<Vec<String>> {
        Ok(self
            .entries()
            .await?
            .into_iter()
            .filter(|entry| entry.status == Status::Conflicted)
            .map(|entry| entry.path)
            .collect())
    }

    /// Where in the SVN repository the working copy is, such as `^/trunk`.
    pub(super) async fn branch(&self) -> Option<String> {
        output_of(self.run(&["info", "--show-item", "relative-url"]).await)
            .map(|branch| branch.trim().to_owned())
            .filter(|branch| !branch.is_empty())
    }

    pub(super) async fn recent_subjects(&self, count: usize) -> Vec<String> {
        output_of(self.run(&["log", "-l", &count.to_string()]).await)
            .map(|log| log_subjects(&log))
            .unwrap_or_default()
    }

    pub(super) async fn diffs(&self, entries: &[Entry]) -> Vec<(String, String)> {
        let mut diffs = Vec::new();

        for entry in entries {
            // A rename is still a missing file and a new one until Loom moves it.
            let diff = if matches!(entry.status, Status::Untracked | Status::Renamed) {
                untracked_diff(&self.root, &entry.path).await
            } else {
                let target = target(&entry.path);
                output_of(self.run(&["diff", "--", &target]).await).unwrap_or_default()
            };

            diffs.push((entry.path.clone(), diff));
        }

        diffs
    }

    /// Adds the new files, deletes the missing ones and records the moved ones, then commits each
    /// ticked path on its own, so a ticked folder doesn't take the unticked files in it along.
    pub(super) async fn commit(&self, entries: &[Entry], message: &str) -> Result<String, Unpublished> {
        let of = |status: Status| entries.iter().filter(move |entry| entry.status == status);

        self.each("add", &["--parents"], of(Status::Untracked)).await?;
        self.each("delete", &[], of(Status::Missing)).await?;

        for entry in of(Status::Renamed) {
            if let Some(from) = &entry.from {
                self.record_move(from, &entry.path).await.map_err(Unpublished::failed)?;
            }
        }

        let mut committed: Vec<&str> = Vec::new();
        for entry in entries {
            committed.push(&entry.path);
            committed.extend(entry.from.as_deref());
        }

        // A folder that was just added brings what `svn add` added inside it, and the folders
        // `--parents` added above a new or moved file come too.
        let added_folders: Vec<String> = of(Status::Untracked)
            .filter(|entry| Path::new(&self.root).join(&entry.path).is_dir())
            .map(|entry| format!("{}/", entry.path))
            .collect();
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

        let targets = TempFile::new(targets(committed.into_iter()).into_bytes())
            .await
            .map_err(Unpublished::failed)?;
        let message = TempFile::new(message.as_bytes().to_vec())
            .await
            .map_err(Unpublished::failed)?;
        let result = self
            .run(&[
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
                behind: out_of_date(&error),
                error,
            });
        }

        committed_revision(&result.output())
            .map(|revision| format!("r{revision}"))
            .ok_or_else(|| Unpublished::failed("SVN didn't say which revision it committed."))
    }

    /// Runs a subcommand on every one of the entries, if there are any.
    async fn each<'a>(
        &self,
        subcommand: &str,
        options: &[&str],
        entries: impl Iterator<Item = &'a Entry>,
    ) -> Result<(), Unpublished> {
        let targets = targets(entries.map(|entry| entry.path.as_str()));
        if targets.is_empty() {
            return Ok(());
        }

        let file = TempFile::new(targets.into_bytes()).await.map_err(Unpublished::failed)?;
        let mut arguments = vec![subcommand, "--targets", file.path()];
        arguments.extend(options);

        self.run(&arguments)
            .await
            .map_err(|error| Unpublished::failed(error.to_string()))
            .and_then(|result| failure(result).map_err(Unpublished::failed))
    }

    /// Records a file someone moved without telling SVN as a move, so it keeps its history. SVN
    /// moves only a file it can see where it was, so the moved file steps aside while SVN restores
    /// the old one and moves it, and then takes its place again.
    async fn record_move(&self, from: &str, to: &str) -> Result<(), String> {
        let root = Path::new(&self.root);
        let moved = root.join(to);
        let aside = root.join(format!("{to}.loom-moving"));

        tokio::fs::rename(&moved, &aside)
            .await
            .map_err(|error| format!("Loom couldn't move {to} aside to record its move: {error}"))?;

        let recorded = async {
            let run = async |arguments: &[&str]| failure(self.run(arguments).await.map_err(|error| error.to_string())?);

            run(&["revert", "--", &target(from)]).await?;
            run(&["move", "--parents", "--", &target(from), &target(to)]).await
        }
        .await;

        if recorded.is_err() {
            // Back as it was: the old file gone again, the moved one where the user put it.
            let _ = self.run(&["revert", "--", &target(to)]).await;
            let _ = tokio::fs::remove_file(root.join(from)).await;
        }

        let _ = tokio::fs::remove_file(&moved).await;
        tokio::fs::rename(&aside, &moved)
            .await
            .map_err(|error| format!("Loom couldn't put {to} back after recording its move: {error}"))?;

        recorded
    }

    /// Asks the server which paths have changed there since the working copy was last updated.
    pub(super) async fn standing(&self) -> Standing {
        let (behind, error) = match self.run(&["status", "--show-updates", "--quiet"]).await {
            Ok(result) if result.successful() => (Some(paths_out_of_date(&result.output())), None),
            Ok(result) => (None, Some(process_error(&result))),
            Err(error) => (None, Some(error.to_string())),
        };

        Standing {
            vcs: Vcs::Svn,
            branch: self.branch().await,
            upstream: None,
            behind,
            ahead: None,
            error,
        }
    }

    /// Updates the working copy to the latest revision, leaving conflicts for the Chat.
    pub(super) async fn update(&self) -> Result<Pulled, String> {
        let result = self
            .run(&["update", "--accept", "postpone"])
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

    async fn run(&self, arguments: &[&str]) -> laravel::Result<ProcessResult> {
        let config = laravel::config();
        let loom = config.section::<Loom>();
        let mut command: Vec<&str> = vec![&loom.svn_bin];
        command.extend(loom.svn_script.as_deref());
        command.push("--non-interactive");
        command.extend(arguments);

        Process::new(command).path(&self.root).timeout(5.minutes()).run().await
    }
}

/// `svn status --show-updates`: the paths with a newer revision on the server, marked `*` in the
/// ninth column.
fn paths_out_of_date(output: &str) -> u64 {
    output.lines().filter(|line| line.chars().nth(8) == Some('*')).count() as u64
}

/// `svn status`: seven columns of codes, a space, then the path. Lines that aren't an entry, such
/// as a tree conflict's description, are skipped.
fn entries(output: &str) -> Vec<Entry> {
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
fn log_subjects(log: &str) -> Vec<String> {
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
fn target(path: &str) -> String {
    if path.contains('@') {
        format!("{path}@")
    } else {
        path.to_owned()
    }
}

/// The contents of a `--targets` file: one target a line.
fn targets<'a>(paths: impl Iterator<Item = &'a str>) -> String {
    paths.map(target).collect::<Vec<_>>().join("\n")
}

/// Whether SVN refused a commit because the working copy is behind the repository.
fn out_of_date(error: &str) -> bool {
    let error = error.to_lowercase();

    ["e155011", "e160024", "e160028", "e170004", "out of date", "out-of-date"]
        .iter()
        .any(|sign| error.contains(sign))
}

#[cfg(test)]
mod tests {
    use super::super::entry;
    use super::*;

    #[test]
    fn the_paths_marked_newer_on_the_server_are_out_of_date() {
        let output = "M       *        6   src\\main.c\n        *        6   notes.txt\nM               6   mine.c\nStatus against revision:      8\n";

        assert_eq!(paths_out_of_date(output), 2);
    }

    #[test]
    fn status_reads_the_code_columns_and_skips_what_isnt_an_entry() {
        let output = "M       src\\main.c\n?       notes.txt\n!       gone.c\nD       removed.c\n M      props.c\nA  +    copied.c\n      C tree.c\n      >   local file edit, incoming file delete\nX       vendor\nC       clash.c\n";

        assert_eq!(
            entries(output),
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
    fn log_gives_the_first_line_of_each_message() {
        let log = "------------------------------------------------------------------------\nr12 | ana | 2026-12-01 10:00:00 +0100 (Tue, 01 Dec 2026) | 2 lines\n\nABC-12: fix the parser\nIt dropped quotes.\n------------------------------------------------------------------------\nr11 | ben | 2026-11-30 09:00:00 +0100 (Mon, 30 Nov 2026) | 1 line\n\nABC-11: add logging\n------------------------------------------------------------------------\n";

        assert_eq!(log_subjects(log), ["ABC-12: fix the parser", "ABC-11: add logging"]);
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
    fn tells_an_out_of_date_working_copy_from_other_failures() {
        assert!(out_of_date("svn: E155011: File '/trunk/a.c' is out of date"));
        assert!(!out_of_date("svn: E170013: Unable to connect to a repository"));
    }

    #[test]
    fn an_at_sign_in_a_path_is_escaped() {
        assert_eq!(target("a@b.txt"), "a@b.txt@");
        assert_eq!(target("plain.txt"), "plain.txt");
    }
}
