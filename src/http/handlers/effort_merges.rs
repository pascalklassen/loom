use laravel::prelude::*;

use super::back;
use crate::factory::efforts;
use crate::models::Effort;

/// Merges the Effort's pull request.
pub async fn store(effort: Effort) -> laravel::Result<Redirect> {
    if effort.busy.is_some() {
        return back(Err(laravel::Error::msg("Loom is still busy with this Effort.")));
    }

    back(efforts::merge(effort.id).await)
}
