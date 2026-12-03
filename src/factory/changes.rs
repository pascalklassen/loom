//! What git's patch of a Ticket's or an Effort's Change says, file by file.

use serde::Serialize;
use serde_json::{Value, json};

use super::git;
use crate::models::changed_file::status;

/// One file's part of a Ticket's or an Effort's Change.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct FileChange<'a> {
    pub path: String,
    /// Where a renamed file came from.
    pub old_path: Option<String>,
    pub status: &'static str,
    pub added: u64,
    pub removed: u64,
    /// Its diff was too large for Loom to keep: only its counts are known.
    pub too_large: bool,
    /// Its part of the patch, from its `diff --git` line on.
    #[serde(skip)]
    pub patch: &'a str,
}

/// The size of a whole Change, as its header button shows it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct Totals {
    pub files: usize,
    pub added: u64,
    pub removed: u64,
}

/// Each file a patch changes, in the patch's order.
pub fn summarise(patch: &str) -> Vec<FileChange<'_>> {
    git::file_diffs(patch).into_iter().map(summarise_file).collect()
}

/// A Ticket's or an Effort's Change as the Changes sheet loads it: each file with its own part of
/// the patch.
pub fn shown(patch: &str) -> Value {
    let files: Vec<Value> = summarise(patch)
        .into_iter()
        .map(|file| {
            let mut shown = json!(file);
            shown["patch"] = json!(file.patch);
            shown
        })
        .collect();

    json!({ "files": files })
}

/// The size of a patch, or nothing when it changes no file.
pub fn totals(files: &[FileChange]) -> Option<Totals> {
    (!files.is_empty()).then(|| Totals {
        files: files.len(),
        added: files.iter().map(|file| file.added).sum(),
        removed: files.iter().map(|file| file.removed).sum(),
    })
}

fn summarise_file(diff: &str) -> FileChange<'_> {
    let mut lines = diff.lines();
    let first = lines.next().unwrap_or_default();
    let (mut old_path, mut new_path) = paths_of(first);
    let header: Vec<&str> = lines.by_ref().take_while(|line| !line.starts_with("@@")).collect();
    let (mut added, mut removed) = git::line_counts(lines);
    let (mut created, mut deleted, mut renamed, mut binary, mut too_large) = (false, false, false, false, false);

    for line in header {
        if line.starts_with("new file mode") {
            created = true;
        } else if line.starts_with("deleted file mode") {
            deleted = true;
        } else if let Some(path) = line.strip_prefix("rename from ") {
            renamed = true;
            old_path = path.to_owned();
        } else if let Some(path) = line.strip_prefix("rename to ") {
            new_path = path.to_owned();
        } else if let Some(path) = line.strip_prefix("--- a/") {
            old_path = path.trim_end_matches('\t').to_owned();
        } else if let Some(path) = line.strip_prefix("+++ b/") {
            new_path = path.trim_end_matches('\t').to_owned();
        } else if line.starts_with("Binary files ") {
            binary = true;
        } else if let Some(counts) = line.strip_prefix(git::TOO_LARGE) {
            too_large = true;
            (added, removed) = counts_of(counts);
        }
    }

    let status = if binary {
        status::BINARY
    } else if renamed {
        status::RENAMED
    } else if created {
        status::ADDED
    } else if deleted {
        status::DELETED
    } else {
        status::MODIFIED
    };

    FileChange {
        path: if deleted { old_path.clone() } else { new_path },
        old_path: renamed.then_some(old_path),
        status,
        added,
        removed,
        too_large,
        patch: diff,
    }
}

/// The paths in `diff --git a/<old> b/<new>`. Both are the same unless the file was renamed, and a
/// rename names them again on lines of their own.
fn paths_of(first: &str) -> (String, String) {
    let rest = first.strip_prefix("diff --git a/").unwrap_or(first);
    let half = rest.len().saturating_sub(3) / 2;

    if rest.len() >= 3 && rest.get(half..half + 3) == Some(" b/") && rest[..half] == rest[half + 3..] {
        return (rest[..half].to_owned(), rest[..half].to_owned());
    }

    match rest.split_once(" b/") {
        Some((old, new)) => (old.to_owned(), new.to_owned()),
        None => (rest.to_owned(), rest.to_owned()),
    }
}

fn counts_of(text: &str) -> (u64, u64) {
    let mut counts = text.split_whitespace();
    let mut next = |sign: char| {
        counts
            .next()
            .and_then(|count| count.strip_prefix(sign))
            .and_then(|count| count.parse().ok())
            .unwrap_or(0)
    };

    (next('+'), next('-'))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_too_large_to_keep_is_summarised_from_its_counts() {
        let patch = format!(
            "diff --git a/big.txt b/big.txt\nindex 1..2 100644\n--- a/big.txt\n+++ b/big.txt\n{} +1200 -3\n",
            git::TOO_LARGE
        );

        assert_eq!(
            summarise(&patch),
            vec![FileChange {
                path: "big.txt".into(),
                old_path: None,
                status: status::MODIFIED,
                added: 1200,
                removed: 3,
                too_large: true,
                patch: &patch,
            }]
        );
    }

    #[test]
    fn a_deleted_file_is_named_by_its_old_path() {
        let patch = "diff --git a/gone.txt b/gone.txt\ndeleted file mode 100644\nindex 1..0\n--- a/gone.txt\n+++ /dev/null\n@@ -1,2 +0,0 @@\n-a\n-b\n";

        let file = &summarise(patch)[0];

        assert_eq!(
            (file.path.as_str(), file.status, file.removed),
            ("gone.txt", status::DELETED, 2)
        );
    }
}
