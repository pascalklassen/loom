use laravel::prelude::*;

use super::back;
use crate::factory::efforts;
use crate::factory::versioning::Bump;
use crate::models::Effort;

#[laravel::input]
#[validate(anyone)]
pub struct NewBump {
    #[validate(required, one_of("none", "patch", "minor", "major"))]
    bump: String,
}

/// Sets how far the Effort moves the Project's Version.
pub async fn update(effort: Effort, Valid(input): Valid<NewBump>) -> laravel::Result<Redirect> {
    let bump = Bump::parse(&input.bump).expect("validated");

    back(efforts::change_bump(effort, bump).await)
}
