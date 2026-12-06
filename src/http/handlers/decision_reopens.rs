use laravel::auth::Authenticated;
use laravel::prelude::*;

use super::back;
use crate::factory::maps;
use crate::models::{Decision, Map, MapPolicy, User};

/// Reopens a resolved Decision, so the user can revisit its answer.
pub async fn store(Authenticated(user): Authenticated<User>, decision: Decision) -> laravel::Result<Redirect> {
    user.authorize(MapPolicy::drive, &Map::find_or_fail(decision.map_id).await?)
        .await?;
    back(maps::reopen(decision.id).await)
}
