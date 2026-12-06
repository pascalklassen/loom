//! An installed Loom: the desktop app, and the `loom` in its `bin` folder, in the folder the
//! installer made. Neither reads a `.env`: the installer replaces that folder on every Update, so
//! all they keep lives in the Loom home.

use std::io;
use std::path::{Path, PathBuf};

use laravel::crypt::{Cipher, Encrypter};

/// The desktop app's program, named apart from `loom.exe`, which Windows can't tell from `Loom.exe`.
pub const DESKTOP_APP: &str = if cfg!(windows) {
    "loom-desktop.exe"
} else {
    "loom-desktop"
};

/// The port of an installed Loom. It never changes, because each Session's MCP config names it.
pub const PORT: u16 = 7420;

pub struct Installation {
    /// The folder holding the desktop app and Loom's files: `public`, `resources`, `plugin`, `bin`.
    pub dir: PathBuf,
    /// Where it keeps its database, key, log, backups and Accounts.
    pub home: PathBuf,
}

impl Installation {
    /// The installation the `loom` program running now belongs to, if it was installed rather
    /// than built from a checkout.
    pub fn of_this_cli() -> Option<Self> {
        let exe = std::env::current_exe().ok()?;
        let bin = exe.parent()?;
        let dir = bin.parent()?;

        (bin.file_name()? == "bin" && dir.join(DESKTOP_APP).is_file()).then(|| Self::at(dir.to_path_buf()))
    }

    /// The installation in `dir`, whose home is `LOOM_HOME` or `.loom` in the user's home folder.
    pub fn at(dir: PathBuf) -> Self {
        Self { dir, home: home() }
    }

    pub fn desktop_app(&self) -> PathBuf {
        self.dir.join(DESKTOP_APP)
    }

    /// Starts the desktop app, which shows its window, or brings forward the one already running.
    pub fn open_desktop_app(&self) -> io::Result<std::process::Child> {
        crate::running::keep_own_output_to_self();

        std::process::Command::new(self.desktop_app())
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn()
    }

    pub fn cli(&self) -> PathBuf {
        self.dir
            .join("bin")
            .join(if cfg!(windows) { "loom.exe" } else { "loom" })
    }

    pub fn database(&self) -> PathBuf {
        self.home.join("database.sqlite")
    }

    pub fn log(&self) -> PathBuf {
        self.home.join("loom.log")
    }

    /// What an installed Loom runs with, in place of a `.env`. The first call makes its key.
    pub fn env(&self) -> io::Result<Vec<(&'static str, String)>> {
        Ok(vec![
            ("APP_NAME", "Loom".to_owned()),
            ("APP_ENV", "production".to_owned()),
            ("APP_DEBUG", "false".to_owned()),
            ("APP_KEY", self.key()?),
            ("APP_URL", format!("http://127.0.0.1:{PORT}")),
            ("APP_BASE_PATH", self.dir.display().to_string()),
            ("SERVER_HOST", "127.0.0.1".to_owned()),
            ("SERVER_PORT", PORT.to_string()),
            ("LOG_CHANNEL", "stderr".to_owned()),
            ("LOG_LEVEL", "info".to_owned()),
            ("DB_CONNECTION", "sqlite".to_owned()),
            (
                "DATABASE_URL",
                format!(
                    "sqlite://{}?mode=rwc&journal_mode=wal&synchronous=normal&busy_timeout=5000",
                    slashes(&self.database())
                ),
            ),
            ("SESSION_DRIVER", "database".to_owned()),
            ("CACHE_STORE", "memory".to_owned()),
            ("QUEUE_CONNECTION", "sync".to_owned()),
            ("BROADCAST_CONNECTION", "log".to_owned()),
            ("INERTIA_SSR", "false".to_owned()),
            ("LOOM_HOME", self.home.display().to_string()),
            ("LOOM_INSTALLED", "true".to_owned()),
        ])
    }

    fn key(&self) -> io::Result<String> {
        let path = self.home.join("key");

        if let Ok(key) = std::fs::read_to_string(&path)
            && !key.trim().is_empty()
        {
            return Ok(key.trim().to_owned());
        }

        std::fs::create_dir_all(&self.home)?;
        let key = Encrypter::generate_key(Cipher::Aes256Cbc);
        std::fs::write(&path, &key)?;
        Ok(key)
    }

    /// Copies the database to `backups` the first time `version` runs on it, before its
    /// migrations do, so the user can go back to the Version before. Returns the copy, if made.
    pub fn back_up_for(&self, version: &str) -> io::Result<Option<PathBuf>> {
        let marker = self.home.join("version");
        let previous = std::fs::read_to_string(&marker).unwrap_or_default();
        let previous = previous.trim();

        let backup = if previous != version && self.database().is_file() {
            let name = if previous.is_empty() { "unknown" } else { previous };
            let backup = self.home.join("backups").join(format!("database-{name}.sqlite"));
            std::fs::create_dir_all(backup.parent().expect("backups folder"))?;
            std::fs::copy(self.database(), &backup)?;
            Some(backup)
        } else {
            None
        };

        std::fs::create_dir_all(&self.home)?;
        std::fs::write(marker, version)?;
        Ok(backup)
    }
}

/// `LOOM_HOME` if the user set one, or `.loom` in their home folder.
fn home() -> PathBuf {
    std::env::var_os("LOOM_HOME").map_or_else(crate::config::loom::default_home, PathBuf::from)
}

/// A path as a `sqlite://` URL takes it, with forward slashes even on Windows.
fn slashes(path: &Path) -> String {
    path.display().to_string().replace('\\', "/")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn installation(name: &str) -> Installation {
        let root = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("storage/app/testing/installations")
            .join(format!("{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);

        Installation {
            dir: root.join("Loom"),
            home: root.join("home"),
        }
    }

    fn value<'a>(env: &'a [(&str, String)], name: &str) -> &'a str {
        &env.iter().find(|(key, _)| *key == name).expect(name).1
    }

    #[test]
    fn an_installed_loom_keeps_its_key_and_database_in_its_home_and_its_files_in_its_folder() {
        let installation = installation("env");

        let first = installation.env().unwrap();
        let second = installation.env().unwrap();

        assert!(value(&first, "APP_KEY").starts_with("base64:"));
        assert_eq!(
            value(&first, "APP_KEY"),
            value(&second, "APP_KEY"),
            "the key is made once"
        );
        assert_eq!(
            value(&first, "DATABASE_URL"),
            format!(
                "sqlite://{}/database.sqlite?mode=rwc&journal_mode=wal&synchronous=normal&busy_timeout=5000",
                slashes(&installation.home)
            )
        );
        assert_eq!(value(&first, "APP_BASE_PATH"), installation.dir.display().to_string());
        assert_eq!(value(&first, "APP_URL"), "http://127.0.0.1:7420");
        assert_eq!(value(&first, "LOOM_INSTALLED"), "true");
    }

    #[test]
    fn the_database_is_backed_up_once_for_each_new_version() {
        let installation = installation("backups");
        std::fs::create_dir_all(&installation.home).unwrap();

        assert_eq!(installation.back_up_for("0.1.0").unwrap(), None, "no database yet");

        std::fs::write(installation.database(), "0.1.0's data").unwrap();
        assert_eq!(
            installation.back_up_for("0.1.0").unwrap(),
            None,
            "the same Version again"
        );

        let backup = installation.back_up_for("0.2.0").unwrap().expect("a backup");
        assert_eq!(backup, installation.home.join("backups/database-0.1.0.sqlite"));
        assert_eq!(std::fs::read_to_string(backup).unwrap(), "0.1.0's data");
        assert_eq!(installation.back_up_for("0.2.0").unwrap(), None);
    }
}
