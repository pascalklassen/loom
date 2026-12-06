use laravel::auth::Auth;
use laravel::hash::Password;
use laravel::prelude::*;
use laravel::validation::ValidatesRequest;

use super::settings::served_only;
use crate::models::User;

#[laravel::input]
pub struct NewPassword {
    #[validate(required, current_password)]
    current_password: Password,
    #[validate(required, password, confirmed)]
    password: Password,
}

impl ValidatesRequest for NewPassword {
    async fn authorize(_: &Request) -> laravel::Result<bool> {
        served_only()?;

        Ok(true)
    }
}

/// Changes the signed-in User's password. This device stays signed in, and every other is signed out.
pub async fn update(auth: Auth<User>, Valid(input): Valid<NewPassword>) -> laravel::Result<Redirect> {
    auth.update_password(&input.password).await?;

    Ok(Redirect::back())
}
