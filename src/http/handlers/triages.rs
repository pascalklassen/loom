use laravel::prelude::*;

use super::back;
use crate::factory::triage;
use crate::models::Project;

#[laravel::input]
#[validate(anyone)]
pub struct NewTriage {
    #[validate(required)]
    issue: i64,
}

/// Triages an Issue in a Session of its own, or carries on with the one already triaging it.
pub async fn store(project: Project, Valid(input): Valid<NewTriage>) -> laravel::Result<Redirect> {
    match triage::start(&project, input.issue).await {
        Ok(session) => Ok(Redirect::to(format!("/sessions/{}", session.id))),
        Err(error) => back(Err(error)),
    }
}
