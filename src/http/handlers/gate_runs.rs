use laravel::prelude::*;

use super::back;
use crate::factory::efforts;
use crate::models::Effort;

/// Runs the Effort's Merge Gates.
pub async fn store(effort: Effort) -> laravel::Result<Redirect> {
    if effort.busy.is_some() {
        return back(Err(laravel::Error::msg("Loom is still busy with this Effort.")));
    }

    back(efforts::run_merge_gates(effort.id).await)
}
