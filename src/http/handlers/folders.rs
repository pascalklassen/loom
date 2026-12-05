use std::io;
use std::path::Path;
use std::time::{Duration, Instant};

use laravel::config::Section;
use laravel::prelude::*;
use serde_json::{Value, json};

use crate::config::loom::{Loom, user_home};
use crate::models::Project;

#[laravel::query]
pub struct Listing {
    path: Option<String>,
}

/// The folder browser's view of this machine: without a path, the places to start from; with an
/// absolute path, the names of the folders one level inside it. Never a file, never its contents.
pub async fn index(loom: Section<Loom>, Query(listing): Query<Listing>) -> laravel::Result<Json<Value>> {
    let Some(path) = listing.path else {
        return Ok(Json(json!({ "shortcuts": shortcuts().await? })));
    };

    let path = path.trim().trim_matches('"').to_owned();
    let timeout = Duration::from_millis(loom.folder_timeout_ms);

    Ok(Json(match folders_in(&path, timeout).await {
        Ok(folders) => json!({ "path": path, "folders": folders, "error": null }),
        Err(error) => json!({ "path": path, "folders": null, "error": error }),
    }))
}

async fn shortcuts() -> laravel::Result<Vec<Value>> {
    let mut shortcuts: Vec<Value> = drives()
        .into_iter()
        .map(|drive| json!({ "kind": "drive", "name": drive.trim_end_matches(['\\', '/']), "path": drive }))
        .collect();

    if let Some(home) = user_home() {
        shortcuts.push(json!({ "kind": "home", "name": "Home", "path": home.to_string_lossy() }));
    }

    for project in Project::query().order_by(Project::name.asc()).get().await? {
        shortcuts.push(json!({ "kind": "project", "name": project.name, "path": project.path }));
    }

    Ok(shortcuts)
}

/// Lists on a thread of its own, so a folder that never answers only costs that thread.
async fn folders_in(path: &str, timeout: Duration) -> Result<Vec<String>, String> {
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

#[cfg(windows)]
fn drives() -> Vec<String> {
    // SAFETY: GetLogicalDrives takes no arguments and only returns a bit mask.
    let mask = unsafe { windows_sys::Win32::Storage::FileSystem::GetLogicalDrives() };

    (0..26u8)
        .filter(|bit| mask & (1 << bit) != 0)
        .map(|bit| format!("{}:\\", (b'A' + bit) as char))
        .collect()
}

#[cfg(not(windows))]
fn drives() -> Vec<String> {
    vec!["/".to_owned()]
}
