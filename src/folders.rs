//! The folder browser's view of this machine: the names of the folders one level inside a folder,
//! never a file, never its contents.

use std::io;
use std::path::Path;
use std::time::{Duration, Instant};

use crate::factory::working_copy::Vcs;

/// The folders inside `path`, sorted by name. Listed on a thread of its own, so a folder that never
/// answers only costs that thread.
pub async fn list(path: &str, timeout: Duration) -> Result<Vec<String>, String> {
    if !Path::new(path).is_absolute() {
        return Err("Give the folder's full path.".to_owned());
    }

    let deadline = Instant::now() + timeout;
    let owned = path.to_owned();
    let listing = tokio::task::spawn_blocking(move || read_folders(Path::new(&owned), deadline));

    match tokio::time::timeout_at(deadline.into(), listing).await {
        Err(_) => Err(describe(&io::ErrorKind::TimedOut.into())),
        Ok(Err(error)) => Err(error.to_string()),
        Ok(Ok(Err(error))) => Err(describe(&error)),
        Ok(Ok(Ok(folders))) => Ok(folders),
    }
}

/// Also gives up between entries, for a folder that answers but holds more than it can list in time.
fn read_folders(path: &Path, deadline: Instant) -> io::Result<Vec<String>> {
    let mut names = Vec::new();

    for entry in std::fs::read_dir(path)?.flatten() {
        if Instant::now() >= deadline {
            return Err(io::ErrorKind::TimedOut.into());
        }

        let is_folder = entry
            .file_type()
            .is_ok_and(|kind| kind.is_dir() || (kind.is_symlink() && entry.path().is_dir()));

        if is_folder {
            names.push(entry.file_name().to_string_lossy().into_owned());
        }
    }

    names.sort_by_key(|name| name.to_lowercase());

    Ok(names)
}

fn describe(error: &io::Error) -> String {
    match error.kind() {
        io::ErrorKind::TimedOut => "This folder took too long to answer.".to_owned(),
        io::ErrorKind::NotFound => "This folder doesn't exist.".to_owned(),
        io::ErrorKind::PermissionDenied => "Loom may not read this folder.".to_owned(),
        io::ErrorKind::NotADirectory => "This is a file, not a folder.".to_owned(),
        _ => error.to_string(),
    }
}

/// The version control `folder` is the root of: a git repository or an SVN working copy.
pub fn version_control_root(folder: &Path) -> Option<Vcs> {
    if folder.join(".git").exists() {
        Some(Vcs::Git)
    } else if folder.join(".svn").is_dir() {
        Some(Vcs::Svn)
    } else {
        None
    }
}

/// The version control `path` is under, from the nearest folder up that is the root of one.
pub fn version_control(path: &Path) -> Option<Vcs> {
    path.ancestors().find_map(version_control_root)
}

/// Which of the folders inside `path` are roots of version control, by name. Gives up quietly at
/// the timeout, since a badge is only a hint.
pub async fn version_control_roots(path: &str, names: &[String], timeout: Duration) -> Vec<(String, Vcs)> {
    let deadline = Instant::now() + timeout;
    let folders: Vec<_> = names
        .iter()
        .map(|name| (name.clone(), Path::new(path).join(name)))
        .collect();
    let checked = tokio::task::spawn_blocking(move || {
        folders
            .into_iter()
            .take_while(|_| Instant::now() < deadline)
            .filter_map(|(name, folder)| version_control_root(&folder).map(|vcs| (name, vcs)))
            .collect()
    });

    match tokio::time::timeout_at(deadline.into(), checked).await {
        Ok(Ok(roots)) => roots,
        _ => Vec::new(),
    }
}

/// The roots of this machine's drives.
#[cfg(windows)]
pub fn drives() -> Vec<String> {
    // SAFETY: GetLogicalDrives takes no arguments and only returns a bit mask.
    let mask = unsafe { windows_sys::Win32::Storage::FileSystem::GetLogicalDrives() };

    (0..26u8)
        .filter(|bit| mask & (1 << bit) != 0)
        .map(|bit| format!("{}:\\", (b'A' + bit) as char))
        .collect()
}

#[cfg(not(windows))]
pub fn drives() -> Vec<String> {
    vec!["/".to_owned()]
}
