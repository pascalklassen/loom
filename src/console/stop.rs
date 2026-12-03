use std::time::{Duration, Instant};

use laravel::config::Section;
use laravel::config::server::Server;
use laravel::console::{Console, command};

use crate::config::loom::Loom;
use crate::console::theme;
use crate::models::Session;
use crate::models::session::state;
use crate::running::Running;

/// Stop the Loom running in the background.
#[command("stop")]
pub async fn stop(
    /// Stop even when a Session is Working or Needs you.
    #[arg(long)]
    force: bool,
    console: &mut Console,
    loom: Section<Loom>,
    server: Section<Server>,
) -> laravel::Result<u8> {
    theme::weave(console);
    let home = loom.home_path();

    let Some(running) = Running::find(&home).await else {
        console.info("Loom isn't running.");
        return Ok(0);
    };

    let busy = Session::query()
        .filter(Session::state.eq(state::WORKING) | Session::state.eq(state::NEEDS_YOU))
        .order_by(Session::id.asc())
        .get()
        .await?;

    if !busy.is_empty() && !force {
        console.warn(format!(
            "{} cut off mid-turn. They become Interrupted and continue with your next message.",
            plural(busy.len(), "Session would be", "Sessions would be")
        ));
        console.table(
            ["Session", "State"],
            busy.iter()
                .map(|session| [session.title.clone(), shown(&session.state).to_owned()]),
        );

        if !console.confirm("Stop Loom anyway?").default(false).await? {
            console.info("Loom keeps running. Pass --force to stop it anyway.");
            return Ok(1);
        }
    }

    running.shut_down().await?;

    let spinner = console.spinner("Unthreading the loom…")?;
    let deadline = Instant::now() + Duration::from(server.shutdown_timeout) + Duration::from_secs(10);

    while running.is_recorded_in(&home) {
        if Instant::now() > deadline {
            running.kill();
            spinner.cancel("Loom didn't stop in time, so it was ended.")?;
            let _ = std::fs::remove_file(Running::path(&home));
            return Ok(0);
        }

        tokio::time::sleep(Duration::from_millis(200)).await;
    }

    spinner.finish("Loom has stopped.")?;
    Ok(0)
}

fn shown(session_state: &str) -> &'static str {
    match session_state {
        state::NEEDS_YOU => "Needs you",
        _ => "Working",
    }
}

fn plural(count: usize, one: &str, many: &str) -> String {
    if count == 1 {
        format!("1 {one}")
    } else {
        format!("{count} {many}")
    }
}
