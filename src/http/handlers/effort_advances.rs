use laravel::prelude::*;

use super::back;
use crate::factory::efforts::{self, ModelChoice};
use crate::models::Effort;

#[laravel::input]
#[validate(anyone)]
pub struct Advance {
    model: Option<String>,
    #[validate(one_of("low", "medium", "high", "xhigh", "max"))]
    reasoning_level: Option<String>,
}

/// Moves the Effort to its next Stage, at the model the user picked for it if they picked one.
pub async fn store(effort: Effort, Valid(input): Valid<Advance>) -> laravel::Result<Redirect> {
    let choice = input.model.map(|model| ModelChoice {
        model,
        reasoning_level: input.reasoning_level,
    });

    back(efforts::advance(effort.id, choice).await)
}
