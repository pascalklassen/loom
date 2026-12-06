//! How `loom start` and `loom stop` find a Loom that is running. The server writes a state file
//! to `LOOM_HOME` when it boots and removes it when it exits, however it was started.

use std::path::{Path, PathBuf};

use laravel::config::Section;
use laravel::config::server::Server;
use laravel::container::singleton;
use laravel::http::client;
use laravel::prelude::*;
use serde::{Deserialize, Serialize};

use crate::config::loom::Loom;

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Running {
    pub pid: u32,
    pub port: u16,
    /// What `loom stop` must show to ask this Loom to shut down.
    pub token: String,
}

/// What came of asking a Loom to shut down.
pub enum ShutDown {
    Begun,
    /// It shares a terminal, where its Ctrl+C would reach every other program too.
    InATerminal,
}

#[singleton]
async fn this_loom(server: Section<Server>) -> laravel::Result<Running> {
    Ok(Running {
        pid: std::process::id(),
        port: server.port,
        token: laravel::str::random(40),
    })
}

impl Running {
    pub fn path(home: &Path) -> PathBuf {
        home.join("running.json")
    }

    /// The Loom whose state file is in `home`, whether or not it is still up.
    pub fn recorded(home: &Path) -> Option<Self> {
        let contents = std::fs::read_to_string(Self::path(home)).ok()?;
        serde_json::from_str(&contents).ok()
    }

    /// The Loom recorded in `home`, if it is still up. A state file left by a crash is ignored.
    pub async fn find(home: &Path) -> Option<Self> {
        let recorded = Self::recorded(home)?;
        (is_alive(recorded.pid) && recorded.answers().await).then_some(recorded)
    }

    /// Whether `home`'s state file still names this Loom, which a Loom removes last as it exits.
    pub fn is_recorded_in(&self, home: &Path) -> bool {
        Self::recorded(home).is_some_and(|recorded| recorded.pid == self.pid)
    }

    pub fn url(&self) -> String {
        loopback_url(self.port)
    }

    pub async fn answers(&self) -> bool {
        client::get(format!("{}/up", self.url()))
            .timeout(2.seconds())
            .await
            .is_ok_and(|response| response.successful())
    }

    /// Asks this Loom to shut down the way it does on Ctrl+C.
    pub async fn shut_down(&self) -> laravel::Result<ShutDown> {
        let response = client::post(format!("{}/api/shutdown", self.url()))
            .token(&self.token)
            .await?;

        if response.status() == 409 {
            return Ok(ShutDown::InATerminal);
        }

        response.ensure_successful()?;
        Ok(ShutDown::Begun)
    }

    /// Ends this Loom and the Claude Code processes it started, without letting it finish.
    pub fn kill(&self) {
        let pid = self.pid.to_string();

        #[cfg(windows)]
        let _ = std::process::Command::new("taskkill")
            .args(["/PID", &pid, "/T", "/F"])
            .output();

        #[cfg(unix)]
        let _ = std::process::Command::new("kill").args(["-KILL", &pid]).output();
    }
}

/// Where Loom reaches itself, and Claude Code beside it reaches Loom: on loopback, whatever host it
/// binds and whatever public `APP_URL` a reverse proxy gives it.
pub fn loopback_url(port: u16) -> String {
    format!("http://127.0.0.1:{port}")
}

pub async fn record(running: Inject<Running>, loom: Section<Loom>) -> laravel::Result<()> {
    let home = loom.home_path();

    if let Some(other) = Running::recorded(&home).filter(|other| other.pid != running.pid)
        && is_alive(other.pid)
    {
        tracing::warn!(
            "Another Loom (pid {}) is recorded in {}, so `loom stop` won't reach this one.",
            other.pid,
            home.display()
        );
        return Ok(());
    }

    std::fs::create_dir_all(&home)?;
    std::fs::write(Running::path(&home), serde_json::to_string_pretty(&*running)?)?;
    Ok(())
}

pub async fn forget(running: Inject<Running>, loom: Section<Loom>) -> laravel::Result<()> {
    let home = loom.home_path();

    if running.is_recorded_in(&home) {
        std::fs::remove_file(Running::path(&home))?;
    }

    Ok(())
}

/// Whether this Loom may raise Ctrl+C on itself without reaching other programs. On Windows that
/// signal goes to every process on the console, which only `loom start` gives a Loom to itself.
pub fn can_interrupt_itself(loom: &Loom) -> bool {
    cfg!(unix) || loom.detached
}

/// The framework shuts down gracefully only on a signal, so Loom sends one to itself.
pub fn interrupt_itself() {
    #[cfg(windows)]
    {
        use windows_sys::Win32::System::Console::{CTRL_C_EVENT, GenerateConsoleCtrlEvent, SetConsoleCtrlHandler};

        // SAFETY: plain calls into the console API, with no pointers.
        unsafe {
            // A process may have inherited the setting to ignore Ctrl+C, as from `cargo`.
            SetConsoleCtrlHandler(None, 0);
            GenerateConsoleCtrlEvent(CTRL_C_EVENT, 0);
        }
    }

    #[cfg(unix)]
    {
        // SAFETY: sends a signal to this process; no memory is involved.
        unsafe {
            libc::kill(libc::getpid(), libc::SIGTERM);
        }
    }
}

/// Windows hands every inheritable handle to a child, so a Loom this command starts would hold the
/// command's own output open, and whoever reads it, an agent say, would wait until Loom stops.
pub fn keep_own_output_to_self() {
    #[cfg(windows)]
    {
        use windows_sys::Win32::Foundation::{HANDLE_FLAG_INHERIT, SetHandleInformation};
        use windows_sys::Win32::System::Console::{GetStdHandle, STD_ERROR_HANDLE, STD_OUTPUT_HANDLE};

        for stream in [STD_OUTPUT_HANDLE, STD_ERROR_HANDLE] {
            // SAFETY: the handle comes from the process's own standard streams; only its flag changes.
            unsafe {
                SetHandleInformation(GetStdHandle(stream), HANDLE_FLAG_INHERIT, 0);
            }
        }
    }
}

/// Whether a process with this id is running.
#[cfg(windows)]
pub fn is_alive(pid: u32) -> bool {
    use windows_sys::Win32::Foundation::{CloseHandle, STILL_ACTIVE};
    use windows_sys::Win32::System::Threading::{GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};

    // SAFETY: the handle is checked before use and closed after; the exit code is a local.
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if process.is_null() {
            return false;
        }

        let mut code = 0;
        let queried = GetExitCodeProcess(process, &mut code) != 0;
        CloseHandle(process);

        queried && code == STILL_ACTIVE as u32
    }
}

#[cfg(unix)]
pub fn is_alive(pid: u32) -> bool {
    // SAFETY: signal 0 only checks that the process exists.
    unsafe { libc::kill(pid as libc::pid_t, 0) == 0 }
}
