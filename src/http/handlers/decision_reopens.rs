use laravel::prelude::*;

use super::back;
use crate::factory::maps;
use crate::models::Decision;

/// Reopens a resolved Decision, so the user can revisit its answer.
pub async fn store(decision: Decision) -> laravel::Result<Redirect> {
    back(maps::reopen(decision.id).await)
}
