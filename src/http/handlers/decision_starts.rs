use laravel::auth::Authenticated;
use laravel::prelude::*;

use super::back;
use crate::factory::maps;
use crate::models::{Decision, Map, MapPolicy, User};

/// Starts a HITL Decision on the Map's frontier in a Session and Worktree of its own.
pub async fn store(Authenticated(user): Authenticated<User>, decision: Decision) -> laravel::Result<Redirect> {
    user.authorize(MapPolicy::drive, &Map::find_or_fail(decision.map_id).await?)
        .await?;
    back(maps::start_decision(decision.id).await)
}
