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

    /// The Loom recorded in `home`, if it still answers. A state file left by a crash is ignored.
    pub async fn find(home: &Path) -> Option<Self> {
        let recorded = Self::recorded(home)?;
        recorded.answers().await.then_some(recorded)
    }

    /// Whether `home`'s state file still names this Loom, which a Loom removes last as it exits.
    pub fn is_recorded_in(&self, home: &Path) -> bool {
        Self::recorded(home).is_some_and(|recorded| recorded.pid == self.pid)
    }

    pub fn url(&self) -> String {
        format!("http://127.0.0.1:{}", self.port)
    }

    pub async fn answers(&self) -> bool {
        client::get(format!("{}/up", self.url()))
            .timeout(2.seconds())
            .await
            .is_ok_and(|response| response.successful())
    }

    /// Asks this Loom to shut down the way it does on Ctrl+C.
    pub async fn shut_down(&self) -> laravel::Result<()> {
        client::post(format!("{}/api/shutdown", self.url()))
            .token(&self.token)
            .ensure_successful()
            .await?;
        Ok(())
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

pub async fn record(running: Inject<Running>, loom: Section<Loom>) -> laravel::Result<()> {
    let home = loom.home_path();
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
