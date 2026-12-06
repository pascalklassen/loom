//! Keeps a Session's Change: each file Claude Code edited through its file tools, from before its
//! first edit to after its last (ADR 0006).

use std::path::Path;
use std::time::Duration;

use laravel::model::{create, update};
use similar::{ChangeTag, TextDiff};

use super::SessionHub;
use crate::claude::protocol::FileEdit;
use crate::models::changed_file::{SIZE_LIMIT, status};
use crate::models::{ChangedFile, Session};

impl SessionHub {
    /// Takes one of Claude Code's edits into the Session's Change, and tells the pages showing it.
    pub(crate) async fn record_edit(&self, session_id: i64, edit: &FileEdit) -> laravel::Result<()> {
        let session = Session::find_or_fail(session_id).await?;
        let path = relative_path(&session.cwd, &edit.path);
        let known =
            ChangedFile::first_where(ChangedFile::session_id.eq(session_id) & ChangedFile::path.eq(&path)).await?;

        let (status, before, too_large) = match &known {
            Some(file) => (file.status.clone(), file.before.clone(), file.too_large),
            None => {
                let status = if edit.before.is_some() {
                    status::MODIFIED
                } else {
                    status::ADDED
                };
                (status.to_owned(), edit.before.clone(), false)
            }
        };
        let too_large = too_large
            || before.as_ref().is_some_and(|before| before.len() > SIZE_LIMIT)
            || edit.after.len() > SIZE_LIMIT;

        let (before, after, (added, removed)) = if too_large {
            (None, None, (0, 0))
        } else {
            let counts = line_counts(before.as_deref().unwrap_or_default(), &edit.after);
            (before, Some(edit.after.clone()), counts)
        };

        match known {
            Some(file) => {
                update!(ChangedFile::query().filter(ChangedFile::id.eq(file.id)) {
                    before: before,
                    after: after,
                    added: added,
                    removed: removed,
                    too_large: too_large,
                })
                .await?;
            }
            None => {
                create!(ChangedFile {
                    session_id,
                    path,
                    status,
                    before,
                    after,
                    added,
                    removed,
                    too_large,
                })
                .await?;
            }
        }

        self.changed("sessions", session_id, session.user_id);

        Ok(())
    }
}

/// The file's path relative to the working directory, with `/` between its parts, when it lies inside.
fn relative_path(cwd: &str, file: &str) -> String {
    let inside = |cwd: &Path, file: &Path| {
        file.strip_prefix(cwd).ok().map(|relative| {
            relative
                .components()
                .map(|part| part.as_os_str().to_string_lossy())
                .collect::<Vec<_>>()
                .join("/")
        })
    };

    inside(Path::new(cwd), Path::new(file))
        .or_else(|| {
            let cwd = std::fs::canonicalize(cwd).ok()?;
            let file = std::fs::canonicalize(file).ok()?;
            inside(&cwd, &file)
        })
        .unwrap_or_else(|| file.to_owned())
}

/// The lines added and removed between two versions of a file.
fn line_counts(before: &str, after: &str) -> (i64, i64) {
    let diff = TextDiff::configure()
        .timeout(Duration::from_secs(2))
        .diff_lines(before, after);

    diff.iter_all_changes()
        .fold((0, 0), |(added, removed), change| match change.tag() {
            ChangeTag::Insert => (added + 1, removed),
            ChangeTag::Delete => (added, removed + 1),
            ChangeTag::Equal => (added, removed),
        })
}
