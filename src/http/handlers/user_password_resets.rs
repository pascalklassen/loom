use laravel::auth::Authenticated;
use laravel::hash::Password;
use laravel::model::update;
use laravel::prelude::*;

use crate::models::{User, UserPolicy};

#[laravel::input]
#[validate(authenticated)]
pub struct NewPassword {
    #[validate(required, password)]
    password: Password,
}

/// Gives another User a new password, since Loom sends no email to reset one. A new hash signs them
/// out wherever they were signed in.
pub async fn update(
    me: Authenticated<User>,
    user: User,
    Valid(input): Valid<NewPassword>,
) -> laravel::Result<Redirect> {
    me.authorize(UserPolicy::manage, &user).await?;

    update!(User::query().filter(User::id.eq(user.id)) { password: input.password }).await?;

    Ok(Redirect::back())
}
