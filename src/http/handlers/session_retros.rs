use laravel::prelude::*;

use super::back;
use crate::factory::retros;
use crate::models::Session;

/// Starts a Retro on the Chat, in a Session of its own, and opens it.
pub async fn store(session: Session) -> laravel::Result<Redirect> {
    match retros::start_on_chat(&session).await {
        Ok(retro) => Ok(Redirect::to(format!("/sessions/{}", retro.id))),
        Err(error) => back(Err(error)),
    }
}
