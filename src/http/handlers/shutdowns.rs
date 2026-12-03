//! How `loom stop` asks a running Loom to shut down.

use laravel::config::Section;
use laravel::prelude::*;

use crate::config::loom::Loom;
use crate::running::{self, Running};

pub async fn store(running: Inject<Running>, loom: Section<Loom>, request: Request) -> laravel::Result<StatusCode> {
    if !request.ip().is_loopback() || request.bearer_token() != Some(running.token.as_str()) {
        laravel::abort!(403);
    }

    if !running::can_interrupt_itself(&loom) {
        laravel::abort!(409);
    }

    laravel::task::spawn(async {
        // Lets this answer reach `loom stop` before the server stops taking requests.
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        running::interrupt_itself();
    });

    Ok(StatusCode::ACCEPTED)
}
