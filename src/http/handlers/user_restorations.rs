use laravel::auth::Authenticated;
use laravel::prelude::*;

use crate::models::{User, UserPolicy};

/// Restores a removed User, who signs in again and finds their work as they left it.
pub async fn store(me: Authenticated<User>, user: User) -> laravel::Result<Redirect> {
    me.authorize(UserPolicy::manage, &user).await?;

    user.restore().await?;

    Ok(Redirect::back())
}
