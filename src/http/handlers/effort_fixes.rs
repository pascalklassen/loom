use laravel::auth::Authenticated;
use laravel::prelude::*;

use super::back;
use crate::factory::efforts;
use crate::models::{Effort, EffortPolicy, User};

#[laravel::input]
#[validate(anyone)]
pub struct Fix {
    #[validate(required)]
    source: String,
}

/// Starts a Session that fixes the review's findings or the failing Gate.
pub async fn store(
    Authenticated(user): Authenticated<User>,
    effort: Effort,
    Valid(input): Valid<Fix>,
) -> laravel::Result<Redirect> {
    user.authorize(EffortPolicy::drive, &effort).await?;
    back(efforts::start_fix(effort.id, &input.source).await)
}
