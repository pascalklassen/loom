use laravel::auth::Authenticated;
use laravel::prelude::*;

use super::back;
use crate::factory::efforts;
use crate::models::{Effort, EffortPolicy, User};

/// Merges the Effort's pull request.
pub async fn store(Authenticated(user): Authenticated<User>, effort: Effort) -> laravel::Result<Redirect> {
    user.authorize(EffortPolicy::drive, &effort).await?;
    if effort.busy.is_some() {
        return back(Err(laravel::Error::msg("Loom is still busy with this Effort.")));
    }

    back(efforts::merge(effort.id).await)
}
