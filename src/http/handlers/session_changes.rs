use laravel::prelude::*;
use serde_json::json;

use crate::models::{ChangedFile, Session};

/// The Session's Change: each file it changed, with what it held before and after.
pub async fn show(session: Session) -> laravel::Result<Json<serde_json::Value>> {
    let files = ChangedFile::query()
        .filter(ChangedFile::session_id.eq(session.id))
        .order_by(ChangedFile::path.asc())
        .get()
        .await?;

    let files: Vec<_> = files
        .into_iter()
        .map(|file| {
            json!({
                "path": file.path,
                "old_path": null,
                "status": file.status,
                "added": file.added,
                "removed": file.removed,
                "too_large": file.too_large,
                "before": file.before,
                "after": file.after,
            })
        })
        .collect();

    Ok(Json(json!({ "files": files })))
}
