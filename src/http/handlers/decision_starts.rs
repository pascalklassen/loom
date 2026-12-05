use laravel::prelude::*;

use super::back;
use crate::factory::maps;
use crate::models::Decision;

/// Starts a HITL Decision on the Map's frontier in a Session and Worktree of its own.
pub async fn store(decision: Decision) -> laravel::Result<Redirect> {
    back(maps::start_decision(decision.id).await)
}
