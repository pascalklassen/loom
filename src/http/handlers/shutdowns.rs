//! How `loom stop` asks a running Loom to shut down. The framework stops gracefully only on a
//! signal, so Loom sends one to itself.

use laravel::prelude::*;

use crate::running::Running;

pub async fn store(running: Inject<Running>, request: Request) -> laravel::Result<StatusCode> {
    if !request.ip().is_loopback() || request.bearer_token() != Some(running.token.as_str()) {
        laravel::abort!(403);
    }

    laravel::task::spawn(async {
        // Lets this answer reach `loom stop` before the server stops taking requests.
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        interrupt_self();
    });

    Ok(StatusCode::ACCEPTED)
}

/// Raises Ctrl+C on Loom's own console, which every process on that console receives. A Loom that
/// `loom start` launched has a hidden console to itself.
#[cfg(windows)]
fn interrupt_self() {
    use windows_sys::Win32::System::Console::{CTRL_C_EVENT, GenerateConsoleCtrlEvent, SetConsoleCtrlHandler};

    // SAFETY: plain calls into the console API, with no pointers.
    unsafe {
        // A process may have inherited the setting to ignore Ctrl+C, as from `cargo`.
        SetConsoleCtrlHandler(None, 0);
        GenerateConsoleCtrlEvent(CTRL_C_EVENT, 0);
    }
}

#[cfg(unix)]
fn interrupt_self() {
    let _ = std::process::Command::new("kill")
        .args(["-TERM", &std::process::id().to_string()])
        .status();
}
