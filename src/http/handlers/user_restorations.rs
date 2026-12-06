use laravel::auth::Authenticated;
use laravel::prelude::*;

use super::users::{refuse_unless_other, refuse_unless_served};
use crate::models::User;

/// Restores a removed User, who signs in again and finds their work as they left it.
pub async fn store(me: Authenticated<User>, user: User) -> laravel::Result<Redirect> {
    refuse_unless_served()?;
    refuse_unless_other(&me, &user)?;

    user.restore().await?;

    Ok(Redirect::back())
}
