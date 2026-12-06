use laravel::auth::Authenticated;
use laravel::prelude::*;
use serde_json::json;

use crate::models::{ChangedFile, Session, SessionPolicy, User};

/// The Session's Change: each file it changed, with what it held before and after.
pub async fn show(
    Authenticated(user): Authenticated<User>,
    session: Session,
) -> laravel::Result<Json<serde_json::Value>> {
    user.authorize(SessionPolicy::drive, &session).await?;
    Ok(Json(json!({ "files": ChangedFile::with_contents(session.id).await? })))
}
