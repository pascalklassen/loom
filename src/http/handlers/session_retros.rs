use laravel::auth::Authenticated;
use laravel::prelude::*;

use super::back;
use crate::factory::retros;
use crate::models::{Session, SessionPolicy, User};

/// Starts a Retro on the Chat, in a Session of its own, and opens it.
pub async fn store(Authenticated(user): Authenticated<User>, session: Session) -> laravel::Result<Redirect> {
    user.authorize(SessionPolicy::drive, &session).await?;
    match retros::start_on_chat(&user, &session).await {
        Ok(retro) => Ok(Redirect::to(format!("/sessions/{}", retro.id))),
        Err(error) => back(Err(error)),
    }
}
