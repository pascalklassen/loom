use laravel::auth::Authenticated;
use laravel::prelude::*;

use super::back;
use crate::factory::efforts;
use crate::models::{Effort, EffortPolicy, User};

/// Starts a Blocked Effort once each Effort blocking it has merged or been Ended.
pub async fn store(Authenticated(user): Authenticated<User>, effort: Effort) -> laravel::Result<Redirect> {
    user.authorize(EffortPolicy::drive, &effort).await?;
    if effort.busy.is_some() {
        return back(Err(laravel::Error::msg("Loom is still busy with this Effort.")));
    }

    back(efforts::start_blocked(effort.id).await)
}
