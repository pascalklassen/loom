use std::time::{Duration, Instant};

use laravel::config::Section;
use laravel::config::server::Server;
use laravel::console::{Console, command};

use crate::config::loom::Loom;
use crate::console::theme;
use crate::models::Session;
use crate::models::session::state;
use crate::running::{Running, ShutDown};

/// Shut down the Loom running in the background.
#[command("stop")]
pub async fn stop(
    /// Shut down even when a Session is Working or Needs you.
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
                .map(|session| [session.title.clone(), state::label(&session.state).to_owned()]),
        );

        if !console.confirm("Shut Loom down anyway?").default(false).await? {
            console.info("Loom keeps running. Pass --force to shut it down anyway.");
            return Ok(1);
        }
    }

    let deadline = Instant::now() + Duration::from(server.shutdown_timeout) + Duration::from_secs(10);

    match running.shut_down().await {
        Ok(ShutDown::Begun) => {}
        Ok(ShutDown::InATerminal) => {
            console.error("Loom is running in a terminal. Press Ctrl+C there to shut it down.");
            return Ok(1);
        }
        Err(error) => {
            console.warn(format!("Loom didn't take the request to shut down: {error}"));
            return Ok(kill(&running, &home, console));
        }
    }

    let spinner = console.spinner("Unthreading the loom…")?;

    while running.is_recorded_in(&home) {
        if Instant::now() > deadline {
            spinner.cancel("Loom didn't shut down in time.")?;
            return Ok(kill(&running, &home, console));
        }

        tokio::time::sleep(Duration::from_millis(200)).await;
    }

    spinner.finish("Loom has shut down.")?;
    Ok(0)
}

fn kill(running: &Running, home: &std::path::Path, console: &mut Console) -> u8 {
    running.kill();
    let _ = std::fs::remove_file(Running::path(home));
    console.warn("Loom's process was killed. Its Sessions become Interrupted when it next starts.");
    0
}

fn plural(count: usize, one: &str, many: &str) -> String {
    if count == 1 {
        format!("1 {one}")
    } else {
        format!("{count} {many}")
    }
}
