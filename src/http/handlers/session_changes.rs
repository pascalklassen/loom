use laravel::prelude::*;
use serde_json::json;

use crate::models::{ChangedFile, Session};

/// The Session's Change: each file it changed, with what it held before and after.
pub async fn show(session: Session) -> laravel::Result<Json<serde_json::Value>> {
    Ok(Json(json!({ "files": ChangedFile::with_contents(session.id).await? })))
}
