use std::fs::{File, OpenOptions};
use std::io::{Seek, SeekFrom};
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

use laravel::config::Section;
use laravel::console::{Console, command, escape_markup};

use crate::config::loom::Loom;
use crate::console::theme;
use crate::installation::Installation;
use crate::running::Running;

const READY_WITHIN: Duration = Duration::from_secs(30);

/// Start Loom in the background.
#[command("start")]
pub async fn start(console: &mut Console, loom: Section<Loom>) -> laravel::Result<u8> {
    theme::weave(console);
    let home = loom.home_path();

    if let Some(running) = Running::find(&home).await {
        console.info(format!("Loom is already running at {}", running.url()));
        return Ok(0);
    }

    let log = home.join("loom.log");
    let earlier_runs = std::fs::metadata(&log).map_or(0, |log| log.len());

    if loom.installed {
        let Some(installation) = Installation::of_this_cli() else {
            console.error("This `loom` belongs to no installed Loom.");
            return Ok(1);
        };

        let desktop_app = installation.open_desktop_app()?;

        return wait_for(console, &home, desktop_app, earlier_runs, false).await;
    }

    if cfg!(debug_assertions) {
        console.warn(
            "This is a debug build: while it runs, `cargo test` can't rebuild it. \
             Run `cargo build --release` and start target/release/loom instead.",
        );
    }

    std::fs::create_dir_all(&home)?;
    let server = launch(&log)?;

    wait_for(console, &home, server, earlier_runs, true).await
}

/// Waits for the Loom just launched as `server` to answer, and reports how its start went.
async fn wait_for(
    console: &mut Console,
    home: &Path,
    mut server: Child,
    earlier_runs: u64,
    offer_browser: bool,
) -> laravel::Result<u8> {
    let log = home.join("loom.log");

    let spinner = console.spinner("Threading the loom…")?;
    let started = Instant::now();

    let running = loop {
        if server.try_wait()?.is_some() {
            break None;
        }

        if let Some(running) = Running::recorded(home).filter(|running| running.pid == server.id())
            && running.answers().await
        {
            break Some(running);
        }

        if started.elapsed() > READY_WITHIN {
            break None;
        }

        tokio::time::sleep(Duration::from_millis(200)).await;
    };

    let Some(running) = running else {
        spinner.fail("Loom didn't start.")?;
        let _ = server.kill();
        console.note(
            format!("What Loom wrote to {}", log.display()),
            escape_markup(tail(&log, earlier_runs, 20)),
        );
        return Ok(1);
    };

    spinner.finish(format!("Loom is running at {}", running.url()))?;

    if offer_browser && console.confirm("Open Loom in your browser?").default(false).await? {
        open_in_browser(&running.url());
    }

    Ok(0)
}

/// Runs this same binary as the server, detached from the terminal and writing to `log`.
fn launch(log: &Path) -> std::io::Result<Child> {
    let output = OpenOptions::new().create(true).append(true).open(log)?;
    let mut command = Command::new(std::env::current_exe()?);
    command
        .env("LOOM_DETACHED", "true")
        .stdin(Stdio::null())
        .stdout(output.try_clone()?)
        .stderr(output);

    // A console of its own, hidden, so that `loom stop` can raise Ctrl+C on it alone.
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
        crate::running::keep_own_output_to_self();
    }

    // A session of its own, so neither a Ctrl+C in the terminal nor closing it reaches it.
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        // SAFETY: `setsid` is async-signal-safe, as code run between fork and exec must be.
        unsafe {
            command.pre_exec(|| {
                libc::setsid();
                Ok(())
            });
        }
    }

    command.spawn()
}

/// The last `lines` of what was written to `log` after its first `skip` bytes.
fn tail(log: &Path, skip: u64, lines: usize) -> String {
    let contents = File::open(log)
        .and_then(|mut file| {
            file.seek(SeekFrom::Start(skip))?;
            std::io::read_to_string(file)
        })
        .unwrap_or_default();
    let all: Vec<&str> = contents.lines().collect();
    all[all.len().saturating_sub(lines)..].join("\n")
}

fn open_in_browser(url: &str) {
    #[cfg(windows)]
    let opened = Command::new("cmd").args(["/C", "start", "", url]).spawn();
    #[cfg(target_os = "macos")]
    let opened = Command::new("open").arg(url).spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    let opened = Command::new("xdg-open").arg(url).spawn();

    let _ = opened;
}
