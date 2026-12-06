use laravel::auth::Authenticated;
use laravel::prelude::*;

use super::back;
use crate::factory::efforts::{self, ModelChoice};
use crate::models::{Effort, EffortPolicy, User};

#[laravel::input]
#[validate(anyone)]
pub struct Advance {
    /// Where to move, which matters when the Effort has two ways on: out of Grill by the Spec or by
    /// implementing.
    #[validate(one_of("grill", "diagnose", "spec", "tickets", "implement", "review", "gates", "merge"))]
    stage: Option<String>,
    model: Option<String>,
    #[validate(one_of("low", "medium", "high", "xhigh", "max"))]
    reasoning_level: Option<String>,
}

/// Moves the Effort to its next Stage, or the one the user picked, at the model the user picked for it if they picked one.
pub async fn store(
    Authenticated(user): Authenticated<User>,
    effort: Effort,
    Valid(input): Valid<Advance>,
) -> laravel::Result<Redirect> {
    user.authorize(EffortPolicy::drive, &effort).await?;
    let choice = input.model.map(|model| ModelChoice {
        model,
        reasoning_level: input.reasoning_level,
    });

    back(efforts::advance(effort.id, input.stage.as_deref(), choice).await)
}
