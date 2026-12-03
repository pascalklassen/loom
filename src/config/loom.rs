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
    /// Where Loom keeps what belongs to no Project, such as the folders of Project-less Chats.
    #[env("LOOM_HOME")]
    pub home: Option<String>,
    /// Set by `loom start` on the Loom it launches, which has a console to itself.
    #[env("LOOM_DETACHED", default = false)]
    pub detached: bool,
}

impl Loom {
    pub fn home_path(&self) -> PathBuf {
        if let Some(home) = &self.home {
            return PathBuf::from(home);
        }

        let user_home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME"));

        user_home.map_or_else(|| PathBuf::from(".loom"), |home| PathBuf::from(home).join(".loom"))
    }
}
