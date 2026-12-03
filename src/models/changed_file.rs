use laravel::model::model;
use laravel::time::Timestamp;
use serde_json::{Value, json};

/// One file of a Session's Change: what it held before Claude Code's first edit and after its last.
#[model]
pub struct ChangedFile {
    pub id: i64,
    pub session_id: i64,
    /// Relative to the Session's working directory when the file is inside it.
    pub path: String,
    pub status: String,
    /// None for a file Claude Code created, and for one too large to keep.
    pub before: Option<String>,
    /// None for a file too large to keep.
    pub after: Option<String>,
    #[default]
    pub added: i64,
    #[default]
    pub removed: i64,
    #[default]
    pub too_large: bool,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

/// A changed file's status. A Session's Change only ever adds or modifies files; a Ticket's or an
/// Effort's, which comes from git, has the others too.
pub mod status {
    pub const ADDED: &str = "added";
    pub const MODIFIED: &str = "modified";
    pub const DELETED: &str = "deleted";
    pub const RENAMED: &str = "renamed";
    pub const BINARY: &str = "binary";
}

/// Neither side of a file larger than this is kept.
pub const SIZE_LIMIT: usize = 1024 * 1024;

impl ChangedFile {
    /// A Session's changed files as its side panel lists them, without their contents.
    pub async fn listed(session_id: i64) -> laravel::Result<Vec<Value>> {
        Ok(Self::of(session_id).await?.iter().map(Self::summary).collect())
    }

    /// A Session's changed files with what each held before and after, shaped for the Changes
    /// sheet like the files of a Ticket's or an Effort's Change. A Session's never renames one.
    pub async fn with_contents(session_id: i64) -> laravel::Result<Vec<Value>> {
        Ok(Self::of(session_id)
            .await?
            .iter()
            .map(|file| {
                let mut shown = file.summary();
                shown["old_path"] = Value::Null;
                shown["before"] = json!(file.before);
                shown["after"] = json!(file.after);
                shown
            })
            .collect())
    }

    async fn of(session_id: i64) -> laravel::Result<Vec<Self>> {
        Self::query()
            .filter(Self::session_id.eq(session_id))
            .order_by(Self::path.asc())
            .get()
            .await
    }

    fn summary(&self) -> Value {
        json!({
            "path": self.path,
            "status": self.status,
            "added": self.added,
            "removed": self.removed,
            "too_large": self.too_large,
        })
    }
}
