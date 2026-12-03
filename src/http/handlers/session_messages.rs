use laravel::prelude::*;

use super::back;
use crate::factory;
use crate::models::Session;
use crate::sessions::SessionHub;

#[laravel::input]
#[validate(anyone)]
pub struct NewMessage {
    #[validate(required)]
    text: String,
}

pub async fn store(
    session: Session,
    hub: Inject<SessionHub>,
    Valid(input): Valid<NewMessage>,
) -> laravel::Result<Redirect> {
    let sent = async {
        hub.send(session.id, input.text.trim()).await?;
        factory::message_sent(&session).await
    };

    back(sent.await)
}
