use laravel::auth::Authenticated;
use laravel::http::sse::EventStream;
use laravel::prelude::*;

use crate::models::{Session, SessionPolicy, TranscriptEvent, User};
use crate::sessions::{SessionHub, StreamItem};

#[laravel::query]
pub struct Since {
    #[default]
    after: i64,
}

/// Streams a Session's Transcript: first what is stored after `after`, then whatever happens.
pub async fn index(
    Authenticated(user): Authenticated<User>,
    session: Session,
    hub: Inject<SessionHub>,
    Query(since): Query<Since>,
) -> laravel::Result<EventStream> {
    user.authorize(SessionPolicy::drive, &session).await?;
    // Subscribing before reading means nothing falls between the stored events and the live ones.
    let mut live = hub.subscribe(session.id);
    let removal = hub.removal_of(session.user_id);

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

        let following = async {
            // A page that fell behind is cut off here; it reconnects and asks for what it missed.
            while let Ok(item) = live.recv().await {
                if item.seq.is_some_and(|seq| seq <= last) {
                    continue;
                }

                last = item.seq.unwrap_or(last);
                sender.send(Json(item)).await?;
            }

            Ok(())
        };

        // The stream ends with its User's sign-in.
        tokio::select! {
            followed = following => followed,
            () = removal => Ok(()),
        }
    });

    Ok(stream.without_end_event())
}
