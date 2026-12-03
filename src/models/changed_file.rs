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

pub mod status {
    pub const ADDED: &str = "added";
    pub const MODIFIED: &str = "modified";
}

/// Neither side of a file larger than this is kept.
pub const SIZE_LIMIT: usize = 1024 * 1024;

impl ChangedFile {
    /// A Session's changed files as its side panel lists them, without their contents.
    pub async fn listed(session_id: i64) -> laravel::Result<Vec<Value>> {
        let files = Self::query()
            .filter(Self::session_id.eq(session_id))
            .order_by(Self::path.asc())
            .get()
            .await?;

        Ok(files
            .into_iter()
            .map(|file| {
                json!({
                    "path": file.path,
                    "status": file.status,
                    "added": file.added,
                    "removed": file.removed,
                    "too_large": file.too_large,
                })
            })
            .collect())
    }
}
