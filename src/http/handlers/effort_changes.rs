use laravel::auth::Authenticated;
use laravel::prelude::*;

use crate::factory::{changes, efforts};
use crate::models::{Effort, EffortPolicy, User};

/// The Effort's Change: each file it changes, with its part of the patch.
pub async fn show(
    Authenticated(user): Authenticated<User>,
    effort: Effort,
) -> laravel::Result<Json<serde_json::Value>> {
    user.authorize(EffortPolicy::drive, &effort).await?;
    let patch = efforts::change(&effort).await?.unwrap_or_default();

    Ok(Json(changes::shown(&patch)))
}
