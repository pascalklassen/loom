use laravel::prelude::*;

use super::back;
use crate::factory::retros;
use crate::models::Effort;

/// Starts a Retro on the Effort, in a Session of its own, and opens it.
pub async fn store(effort: Effort) -> laravel::Result<Redirect> {
    match retros::start_on_effort(&effort).await {
        Ok(session) => Ok(Redirect::to(format!("/sessions/{}", session.id))),
        Err(error) => back(Err(error)),
    }
}
