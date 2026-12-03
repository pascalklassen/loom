use laravel::prelude::*;

use super::back;
use crate::factory::efforts;
use crate::models::Effort;

/// Moves the Effort to its next Stage.
pub async fn store(effort: Effort) -> laravel::Result<Redirect> {
    back(efforts::advance(effort.id).await)
}
