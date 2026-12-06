use laravel::auth::Authenticated;
use laravel::http::sse::EventStream;
use laravel::prelude::*;
use tokio::sync::broadcast::error::RecvError;

use crate::models::User;
use crate::sessions::SessionHub;

/// Tells the User's open pages that something they may be showing has changed: shared things,
/// and the User's own work.
pub async fn index(Authenticated(user): Authenticated<User>, hub: Inject<SessionHub>) -> EventStream {
    let mut changes = hub.subscribe_to_changes();

    EventStream::channel(async move |sender| {
        loop {
            match changes.recv().await {
                Ok(change) if change.is_for(user.id) => sender.send(Json(change)).await?,
                Ok(_) => {}
                // Changes only say "ask again", so missing some costs nothing.
                Err(RecvError::Lagged(_)) => {}
                Err(RecvError::Closed) => break,
            }
        }

        Ok(())
    })
    .without_end_event()
}
