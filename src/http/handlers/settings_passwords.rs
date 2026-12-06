use laravel::auth::Auth;
use laravel::hash::Password;
use laravel::prelude::*;

use crate::models::User;

#[laravel::input]
#[validate(authenticated)]
pub struct NewPassword {
    #[validate(required, current_password)]
    current_password: Password,
    #[validate(required, password, confirmed)]
    password: Password,
}

/// Changes the signed-in User's password. This device stays signed in, and every other is signed out.
pub async fn update(auth: Auth<User>, Valid(input): Valid<NewPassword>) -> laravel::Result<Redirect> {
    auth.update_password(&input.password).await?;

    Ok(Redirect::back())
}
