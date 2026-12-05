//! Read-only links in a Folder Project's Worktrees (ADR 0007). What the Snapshot doesn't cover is
//! linked into each Worktree at its real path, so an agent can read and build against the whole
//! folder. The links are kept out of git in that Worktree alone, and Sessions there may not edit
//! through them.

use std::path::Path;

use laravel::prelude::*;

use super::git;
use super::project_config::{ProjectConfig, Tracker};
use crate::models::Project;

/// Where a Worktree's links are listed, as the patterns that keep them out of git. It sits in the
/// Worktree's own git folder, so it goes when git lets go of the Worktree.
const LIST: &str = "loom-links";

/// Never linked: SVN's and git's metadata are of no use to an agent.
const NEVER_LINKED: [&str; 2] = [".svn", ".git"];

/// Links what the Project's Snapshot doesn't cover into a Worktree of a Folder Project. A git
/// Project's Worktrees hold the whole repository and need none.
pub async fn create(project: &Project, config: &ProjectConfig, worktree: &str) -> laravel::Result<()> {
    if !project.is_folder() {
        return Ok(());
    }

    let folder = Path::new(&project.path);
    let mut covered = normalized(&config.snapshot_paths);

    // An empty list snapshots everything, so there is nothing left to link.
    if covered.is_empty() {
        return Ok(());
    }

    // Loom writes the Local Tracker's files there itself, so they must never land in the folder.
    if config.tracker == Tracker::Local {
        covered.extend(normalized(std::slice::from_ref(&config.docs_folder)));
    }

    let links = uncovered(folder, "", &covered);

    if links.is_empty() {
        return Ok(());
    }

    // Listed first, so a Worktree whose links were only partly made still has them removed.
    let git_dir = git::output(worktree, &["rev-parse", "--absolute-git-dir"]).await?;
    let list = Path::new(&git_dir).join(LIST);
    let patterns: Vec<String> = links.iter().map(|link| pattern(link)).collect();
    tokio::fs::write(&list, patterns.join("\n") + "\n").await?;

    // Only this Worktree leaves its links out: another may hold those paths as its own files.
    git::output(worktree, &["config", "extensions.worktreeConfig", "true"]).await?;
    git::output(
        worktree,
        &["config", "--worktree", "core.excludesFile", &list.display().to_string()],
    )
    .await?;

    for link in &links {
        let at = Path::new(worktree).join(link);

        if let Some(parent) = at.parent() {
            tokio::fs::create_dir_all(parent).await?;
        }

        junction(&at, &folder.join(link)).await?;
    }

    Ok(())
}

/// The links in a Worktree, relative to it.
pub async fn of(worktree: &str) -> Vec<String> {
    let Ok(git_dir) = git::output(worktree, &["rev-parse", "--absolute-git-dir"]).await else {
        return Vec::new();
    };
    let list = tokio::fs::read_to_string(Path::new(&git_dir).join(LIST))
        .await
        .unwrap_or_default();

    list.lines()
        .filter(|line| !line.is_empty())
        .map(|line| line.trim_start_matches('/').replace('\\', ""))
        .collect()
}

/// Removes a Worktree's links, leaving what they point at alone. Removing a Worktree must start
/// here: `git worktree remove` follows a junction and deletes the real folder's files.
pub async fn remove(worktree: &str) {
    for link in of(worktree).await {
        let at = Path::new(worktree).join(&link);

        if tokio::fs::symlink_metadata(&at)
            .await
            .is_ok_and(|meta| meta.is_symlink())
        {
            #[cfg(windows)]
            let removed = tokio::fs::remove_dir(&at).await;
            #[cfg(not(windows))]
            let removed = tokio::fs::remove_file(&at).await;

            if let Err(error) = removed {
                laravel::report(laravel::Error::msg(format!(
                    "couldn't remove the link {}: {error}",
                    at.display()
                )));
            }
        }
    }
}

/// The rules that stop Claude Code's file tools writing through a Worktree's links, under their
/// path in the Worktree and the real folder's path alike.
pub async fn deny_rules(worktree: &str, folder: &str) -> Vec<String> {
    let mut rules = Vec::new();

    for link in of(worktree).await {
        let real = Path::new(folder).join(&link);

        for pattern in [format!("./{link}/**"), format!("/{}/**", posix(&real))] {
            rules.push(format!("Edit({pattern})"));
            rules.push(format!("Write({pattern})"));
        }
    }

    rules
}

/// The paths, relative to the folder, as forward-slashed paths without a leading or trailing slash.
fn normalized(paths: &[String]) -> Vec<String> {
    paths
        .iter()
        .map(|path| path.replace('\\', "/").trim_matches('/').to_owned())
        .filter(|path| !path.is_empty() && path != ".")
        .collect()
}

/// The folders under `under` that no covered path reaches, descending only into those a covered
/// path lies inside.
fn uncovered(folder: &Path, under: &str, covered: &[String]) -> Vec<String> {
    let Ok(entries) = std::fs::read_dir(folder.join(under)) else {
        return Vec::new();
    };
    let mut names: Vec<String> = entries
        .flatten()
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
        .map(|entry| entry.file_name().to_string_lossy().into_owned())
        .filter(|name| !NEVER_LINKED.contains(&name.as_str()))
        .collect();
    names.sort();

    let mut links = Vec::new();

    for name in names {
        let path = if under.is_empty() {
            name
        } else {
            format!("{under}/{name}")
        };

        if covered.iter().any(|covered| is_within(&path, covered)) {
            continue;
        }

        if covered.iter().any(|covered| is_within(covered, &path)) {
            links.extend(uncovered(folder, &path, covered));
        } else {
            links.push(path);
        }
    }

    links
}

fn is_within(path: &str, folder: &str) -> bool {
    path.eq_ignore_ascii_case(folder)
        || path
            .get(..folder.len())
            .is_some_and(|start| start.eq_ignore_ascii_case(folder))
            && path[folder.len()..].starts_with('/')
}

/// A gitignore pattern matching exactly this path from the Worktree's root.
fn pattern(link: &str) -> String {
    let escaped: String = link
        .chars()
        .flat_map(|character| {
            let escape = matches!(character, '*' | '?' | '[' | ']' | '\\' | '!' | '#' | ' ');
            escape.then_some('\\').into_iter().chain(std::iter::once(character))
        })
        .collect();

    format!("/{escaped}")
}

/// A path as Claude Code's permission rules write it: `C:\Users\me` is `/c/Users/me`.
fn posix(path: &Path) -> String {
    let path = path.display().to_string().replace('\\', "/");

    match path.split_once(":/") {
        Some((drive, rest)) if drive.len() == 1 => format!("/{}/{rest}", drive.to_ascii_lowercase()),
        _ => path,
    }
}

#[cfg(windows)]
async fn junction(link: &Path, target: &Path) -> laravel::Result<()> {
    // `mklink` reads a forward slash as a switch.
    let windows = |path: &Path| -> laravel::Result<String> {
        Ok(std::path::absolute(path)?.display().to_string().replace('/', "\\"))
    };
    let (link, target) = (windows(link)?, windows(target)?);

    laravel::process::Process::new(["cmd", "/C", "mklink", "/J", link.as_str(), target.as_str()])
        .timeout(1.minutes())
        .run()
        .await?
        .ensure_successful()?;

    Ok(())
}

#[cfg(not(windows))]
async fn junction(link: &Path, target: &Path) -> laravel::Result<()> {
    tokio::fs::symlink(target, link).await?;

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_paths_no_covered_path_reaches_are_linked() {
        let folder = std::env::temp_dir().join(format!("loom-links-{}", laravel::str::random(8)));
        for dir in ["src/app", "src/lib", "vendor", "docs/efforts/old", "docs/api", ".svn"] {
            std::fs::create_dir_all(folder.join(dir)).unwrap();
        }
        std::fs::write(folder.join("build.xml"), "").unwrap();

        let covered = normalized(&["src/app/".to_owned(), "docs\\efforts".to_owned()]);

        assert_eq!(uncovered(&folder, "", &covered), vec!["docs/api", "src/lib", "vendor"]);

        let _ = std::fs::remove_dir_all(folder);
    }

    #[test]
    fn a_path_within_a_folder_must_be_inside_it() {
        assert!(is_within("src/app", "src"));
        assert!(is_within("SRC", "src"));
        assert!(!is_within("srcs", "src"));
        assert!(!is_within("src", "src/app"));
    }

    #[test]
    fn a_link_is_matched_literally_and_written_for_claude_code_posix_style() {
        assert_eq!(pattern("third party/[x]"), "/third\\ party/\\[x\\]");
        assert_eq!(posix(Path::new("D:\\work\\vendor")), "/d/work/vendor");
    }
}
