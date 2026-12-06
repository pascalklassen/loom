use laravel::auth::Authenticated;
use laravel::prelude::*;

use super::back;
use crate::models::{Session, SessionPolicy, User};
use crate::sessions::SessionHub;

#[laravel::input]
#[validate(anyone)]
pub struct NewModel {
    #[validate(required)]
    model: String,
    #[validate(one_of("low", "medium", "high", "xhigh", "max"))]
    reasoning_level: Option<String>,
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    session: Session,
    hub: Inject<SessionHub>,
    Valid(input): Valid<NewModel>,
) -> laravel::Result<Redirect> {
    user.authorize(SessionPolicy::drive, &session).await?;
    back(
        hub.set_model(session.id, &input.model, input.reasoning_level.as_deref())
            .await,
    )
}
