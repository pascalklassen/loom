use laravel::http::sse::EventStream;
use laravel::prelude::*;
use tokio::sync::broadcast::error::RecvError;

use crate::sessions::SessionHub;

/// Tells open pages that something they may be showing has changed.
pub async fn index(hub: Inject<SessionHub>) -> EventStream {
    let mut changes = hub.subscribe_to_changes();

    EventStream::channel(async move |sender| {
        loop {
            match changes.recv().await {
                Ok(change) => sender.send(Json(change)).await?,
                // Changes only say "ask again", so missing some costs nothing.
                Err(RecvError::Lagged(_)) => {}
                Err(RecvError::Closed) => break,
            }
        }

        Ok(())
    })
    .without_end_event()
}
