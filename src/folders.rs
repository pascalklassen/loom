//! The folder browser's view of this machine: the names of the folders one level inside a folder,
//! never a file, never its contents.

use std::io;
use std::path::Path;
use std::time::{Duration, Instant};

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
