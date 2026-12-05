use std::io;
use std::path::{Component, Path, PathBuf};
use std::time::{Duration, Instant};

use laravel::config::Section;
use laravel::prelude::*;
use serde_json::{Value, json};

use crate::config::loom::{Loom, user_home};
use crate::factory::{project_config, snapshots};
use crate::models::Project;

/// Never offered for a Snapshot, wherever they are.
const HIDDEN: [&str; 3] = [".svn", ".git", ".loom"];

#[laravel::query]
pub struct Listing {
    path: Option<String>,
    /// A Project's folder: the path is then relative to it, for choosing Snapshot paths.
    root: Option<String>,
}

/// The folder browser's view of this machine: without a path, the places to start from; with an
/// absolute path, the names of the folders one level inside it. With a root, the folders inside a
/// path relative to that root that a Snapshot could hold. Never a file, never its contents.
pub async fn index(loom: Section<Loom>, Query(listing): Query<Listing>) -> laravel::Result<Json<Value>> {
    let timeout = Duration::from_millis(loom.folder_timeout_ms);

    if let Some(root) = listing.root {
        let path = listing.path.unwrap_or_default().trim().to_owned();
        let root = root.trim().trim_matches('"').to_owned();

        return Ok(Json(match snapshot_folders_in(&root, &path, timeout).await {
            Ok(folders) => json!({ "path": path, "folders": folders, "error": null }),
            Err(error) => json!({ "path": path, "folders": null, "error": error }),
        }));
    }

    let Some(path) = listing.path else {
        return Ok(Json(json!({ "shortcuts": shortcuts().await? })));
    };

    let path = path.trim().trim_matches('"').to_owned();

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

/// The folders inside `path`, relative to `root`, less those a Snapshot leaves out. A path that
/// leads outside the root, by `..`, from a drive or through a link, is refused.
async fn snapshot_folders_in(root: &str, path: &str, timeout: Duration) -> Result<Vec<String>, String> {
    if !Path::new(root).is_absolute() {
        return Err("Give the Project folder's full path.".to_owned());
    }

    let relative = inside(root, path).ok_or_else(|| "Only folders inside the Project can be chosen.".to_owned())?;
    let relative = relative
        .iter()
        .map(|part| part.to_string_lossy().into_owned())
        .collect::<Vec<_>>()
        .join("/");

    if relative.split('/').any(|part| HIDDEN.contains(&part)) {
        return Err("Loom leaves this folder out of every Snapshot.".to_owned());
    }

    let folder = Path::new(root).join(&relative);
    let folders = folders_in(&folder.to_string_lossy(), timeout).await?;
    let prefix = if relative.is_empty() {
        String::new()
    } else {
        format!("{relative}/")
    };
    let mut asked: Vec<String> = folders
        .iter()
        .filter(|name| !HIDDEN.contains(&name.as_str()))
        .map(|name| format!("{prefix}{name}/"))
        .collect();
    if !relative.is_empty() {
        asked.push(prefix.clone());
    }

    let ignore = project_config::ignore_patterns(Path::new(root)).await;
    let left_out = snapshots::left_out(root, &ignore, &asked)
        .await
        .map_err(|error| error.to_string())?;

    if left_out.contains(&prefix) {
        return Err("Loom leaves this folder out of every Snapshot.".to_owned());
    }

    Ok(folders
        .into_iter()
        .filter(|name| !HIDDEN.contains(&name.as_str()) && !left_out.contains(&format!("{prefix}{name}/")))
        .collect())
}

/// The relative path, when it names a place inside the root even once links are followed.
fn inside(root: &str, path: &str) -> Option<PathBuf> {
    let path = Path::new(path);
    let mut relative = PathBuf::new();

    for component in path.components() {
        match component {
            Component::Normal(part) => relative.push(part),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => return None,
        }
    }

    let root = Path::new(root);
    if let (Ok(real_root), Ok(real)) = (std::fs::canonicalize(root), std::fs::canonicalize(root.join(&relative)))
        && !real.starts_with(&real_root)
    {
        return None;
    }

    Some(relative)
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
