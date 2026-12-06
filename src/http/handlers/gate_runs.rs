use laravel::auth::Authenticated;
use laravel::prelude::*;

use super::back;
use crate::factory::efforts;
use crate::models::{Effort, EffortPolicy, User};

/// Runs the Effort's Merge Gates.
pub async fn store(Authenticated(user): Authenticated<User>, effort: Effort) -> laravel::Result<Redirect> {
    user.authorize(EffortPolicy::drive, &effort).await?;
    if effort.busy.is_some() {
        return back(Err(laravel::Error::msg("Loom is still busy with this Effort.")));
    }

    back(efforts::run_merge_gates(effort.id).await)
}
