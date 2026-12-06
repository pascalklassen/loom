use laravel::auth::Authenticated;
use laravel::prelude::*;

use super::back;
use crate::factory::retros;
use crate::models::{Effort, EffortPolicy, User};

/// Starts a Retro on the Effort, in a Session of its own, and opens it.
pub async fn store(Authenticated(user): Authenticated<User>, effort: Effort) -> laravel::Result<Redirect> {
    user.authorize(EffortPolicy::drive, &effort).await?;
    match retros::start_on_effort(&user, &effort).await {
        Ok(session) => Ok(Redirect::to(format!("/sessions/{}", session.id))),
        Err(error) => back(Err(error)),
    }
}
