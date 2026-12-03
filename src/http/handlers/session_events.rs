use laravel::http::sse::EventStream;
use laravel::prelude::*;
use tokio::sync::broadcast::error::RecvError;

use crate::models::{Session, TranscriptEvent};
use crate::sessions::{SessionHub, StreamItem};

#[laravel::query]
pub struct Since {
    #[default]
    after: i64,
}

/// Streams a Session's Transcript: first what is stored after `after`, then whatever happens.
pub async fn index(
    session: Session,
    hub: Inject<SessionHub>,
    Query(since): Query<Since>,
) -> laravel::Result<EventStream> {
    // Subscribing before reading means nothing falls between the stored events and the live ones.
    let mut live = hub.subscribe(session.id);

    let stored = TranscriptEvent::query()
        .filter(TranscriptEvent::session_id.eq(session.id) & TranscriptEvent::seq.gt(since.after))
        .order_by(TranscriptEvent::seq.asc())
        .get()
        .await?;

    let stream = EventStream::channel(async move |sender| {
        let mut last = since.after;

        for event in stored {
            last = event.seq;
            sender.send(Json(StreamItem::from(event))).await?;
        }

        loop {
            match live.recv().await {
                Ok(item) => {
                    if item.seq.is_some_and(|seq| seq <= last) {
                        continue;
                    }

                    last = item.seq.unwrap_or(last);
                    sender.send(Json(item)).await?;
                }
                // A page that fell behind reconnects and asks for what it missed.
                Err(RecvError::Lagged(_) | RecvError::Closed) => break,
            }
        }

        Ok(())
    });

    Ok(stream.without_end_event())
}
