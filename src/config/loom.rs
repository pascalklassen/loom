use std::path::PathBuf;

use laravel::config::Section;

#[derive(Clone, Section)]
pub struct Loom {
    /// The Claude Code program Loom drives.
    #[env("LOOM_CLAUDE_BIN", default = "claude")]
    pub claude_bin: String,
    /// One argument put before Loom's own, for running a script as Claude Code in tests.
    #[env("LOOM_CLAUDE_SCRIPT")]
    pub claude_script: Option<String>,
    /// The SVN command-line client Loom commits a Chat's work with in an SVN working copy.
    #[env("LOOM_SVN_BIN", default = "svn")]
    pub svn_bin: String,
    /// One argument put before Loom's own, for running a script as `svn` in tests.
    #[env("LOOM_SVN_SCRIPT")]
    pub svn_script: Option<String>,
    /// The GitHub CLI Loom publishes and reads a Project's issues and pull requests with.
    #[env("LOOM_GH_BIN", default = "gh")]
    pub gh_bin: String,
    /// One argument put before Loom's own, for running a script as `gh` in tests.
    #[env("LOOM_GH_SCRIPT")]
    pub gh_script: Option<String>,
    /// Where Loom keeps what belongs to no Project, such as the folders of Project-less Chats.
    #[env("LOOM_HOME")]
    pub home: Option<String>,
    /// Set by `loom start` on the Loom it launches, which has a console to itself.
    #[env("LOOM_DETACHED", default = false)]
    pub detached: bool,
    /// Set on the Loom the desktop app runs, and on the `loom` installed beside it.
    #[env("LOOM_INSTALLED", default = false)]
    pub installed: bool,
    /// Set by the Docker image of a Served Loom, which Users sign in to. Never a user setting.
    #[env("LOOM_SERVED", default = false)]
    pub served: bool,
    /// How long the folder browser waits on one folder, such as a slow network drive, before giving up.
    #[env("LOOM_FOLDER_TIMEOUT_MS", default = 5000)]
    pub folder_timeout_ms: u64,
    /// Whether Folder Projects' repositories run git's file-system monitor, which keeps a daemon
    /// per folder so a Snapshot only reads files that changed.
    #[env("LOOM_FSMONITOR", default = true)]
    pub fsmonitor: bool,
    /// Whether Loom offers to exclude its folders from Microsoft Defender's scans. Tests turn it
    /// off, but for those of the offer itself.
    #[env("LOOM_DEFENDER", default = true)]
    pub defender: bool,
    /// The PowerShell Loom asks Defender through.
    #[env("LOOM_DEFENDER_BIN", default = "powershell.exe")]
    pub defender_bin: String,
    /// A script run in place of Loom's own Defender script, for standing in for Defender in tests.
    /// Loom runs it without asking Windows for an administrator.
    #[env("LOOM_DEFENDER_SCRIPT")]
    pub defender_script: Option<String>,
}

impl Loom {
    /// This Loom's Version. A Loom built from a checkout says so, to tell it from the installed one.
    pub fn version(&self) -> String {
        let version = env!("CARGO_PKG_VERSION");

        if self.installed {
            version.to_owned()
        } else {
            format!("{version}-dev")
        }
    }

    pub fn home_path(&self) -> PathBuf {
        self.home.as_ref().map_or_else(default_home, PathBuf::from)
    }
}

/// `.loom` in the user's home folder.
pub fn default_home() -> PathBuf {
    user_home().map_or_else(|| PathBuf::from(".loom"), |home| home.join(".loom"))
}

/// The user's own home folder.
pub fn user_home() -> Option<PathBuf> {
    std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from)
}
