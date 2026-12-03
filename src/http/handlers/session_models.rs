use laravel::prelude::*;

use super::back;
use crate::models::Session;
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
    session: Session,
    hub: Inject<SessionHub>,
    Valid(input): Valid<NewModel>,
) -> laravel::Result<Redirect> {
    back(
        hub.set_model(session.id, &input.model, input.reasoning_level.as_deref())
            .await,
    )
}
