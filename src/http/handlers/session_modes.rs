use laravel::prelude::*;

use super::back;
use crate::models::Session;
use crate::models::session::PERMISSION_MODES;
use crate::sessions::SessionHub;

#[laravel::input]
#[validate(anyone)]
pub struct NewMode {
    #[validate(required)]
    permission_mode: String,
}

pub async fn update(
    session: Session,
    hub: Inject<SessionHub>,
    Valid(input): Valid<NewMode>,
) -> laravel::Result<Redirect> {
    if !PERMISSION_MODES.contains(&input.permission_mode.as_str()) {
        laravel::validation::invalid!(permission_mode => "Loom doesn't offer this permission mode.");
    }

    back(hub.set_mode(session.id, &input.permission_mode).await)
}
