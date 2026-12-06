//! Snapshots of Folder Projects (ADR 0007). Loom keeps a git repository for the folder in its own
//! home, with the folder as its work tree, so git never puts anything in the folder and Loom never
//! runs `svn`.

use std::collections::HashMap;
use std::future::Future;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use laravel::container::singleton;
use laravel::model::update;
use laravel::prelude::*;
use laravel::process::{Process, ProcessResult};

use super::git;
use super::project_config::{self, ProjectConfig};
use crate::config::loom::Loom;
use crate::folders;
use crate::models::Project;
use crate::models::project::snapshot_state;
use crate::sessions::SessionHub;

/// What no Snapshot holds, whatever the Project's config says: SVN's and git's metadata wherever
/// they are, and Loom's own Worktrees. As in a `.gitignore`, a name alone is left out at any depth,
/// and a path only from the folder's root.
const NEVER_HELD: [&str; 3] = [".svn", ".git", ".loom/worktrees"];

/// Whether a path relative to the folder lies in what no Snapshot holds.
pub fn never_holds(path: &str) -> bool {
    NEVER_HELD.iter().any(|left_out| {
        if left_out.contains('/') {
            is_within(path, left_out)
        } else {
            path.split('/').any(|part| part.eq_ignore_ascii_case(left_out))
        }
    })
}

/// Whether a path relative to the folder is `folder` or lies inside it, as Windows compares names.
pub fn is_within(path: &str, folder: &str) -> bool {
    path.eq_ignore_ascii_case(folder)
        || path
            .get(..folder.len())
            .is_some_and(|start| start.eq_ignore_ascii_case(folder))
            && path[folder.len()..].starts_with('/')
}

/// One lock per Folder Project, so two Snapshots never stage into the same index at once.
pub struct SnapshotLocks {
    locks: Mutex<HashMap<i64, Arc<tokio::sync::Mutex<()>>>>,
}

#[singleton]
async fn snapshot_locks() -> laravel::Result<SnapshotLocks> {
    Ok(SnapshotLocks {
        locks: Mutex::default(),
    })
}

/// Where Loom keeps the repository of a new Folder Project.
pub fn new_git_dir(loom: &Loom, folder: &str) -> laravel::Result<String> {
    let name = folder
        .trim_end_matches(['/', '\\'])
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("folder");
    let git_dir = loom
        .home_path()
        .join("folders")
        .join(format!("{name}-{}.git", laravel::str::random(6).to_lowercase()));

    Ok(std::path::absolute(git_dir)?.display().to_string())
}

/// Takes a Snapshot of a Folder Project in the background, telling its page how it goes.
pub fn take_in_background(mut project: Project) {
    laravel::task::spawn(async move {
        let outcome = take(&project).await;
        let (state, error) = match outcome {
            Ok(_) => (snapshot_state::DONE, None),
            Err(error) => (snapshot_state::FAILED, Some(error.to_string())),
        };
        let project_id = project.id;

        let _ = update!(project {
            snapshot_state: state,
            snapshot_error: error
        })
        .await;

        if let Ok(hub) = laravel::resolve::<SessionHub>().await {
            hub.changed("projects", project_id, None);
        }
    });
}

/// Stages the folder's configured paths and commits them onto the Base branch of Loom's
/// repository, and returns that commit. Nothing is committed when nothing changed.
pub async fn take(project: &Project) -> laravel::Result<String> {
    let _locked = lock(project.id).await?;
    let config = project_config::load(project).await;
    let repository = Repository::of(project)?;

    repository.prepare(&config).await?;
    repository.stage(&config).await?;
    repository.commit(&config.base_branch).await?;
    repository.output(&["rev-parse", "HEAD"]).await
}

/// Writes the Change from `snapshot` to `to` into the folder: changed and added files are written,
/// removed ones deleted, and nothing else is touched. Refused when the folder no longer matches
/// the Snapshot, so the user's newer edits are never overwritten. `before_writing` runs once the
/// folder is known to match, with no Snapshot able to start until the Change is written.
pub async fn write_change(
    project: &Project,
    snapshot: &str,
    before_writing: impl Future<Output = laravel::Result<String>>,
) -> laravel::Result<()> {
    let _locked = lock(project.id).await?;
    let config = project_config::load(project).await;
    let repository = Repository::of(project)?;

    repository.prepare(&config).await?;
    repository.stage(&config).await?;

    if !repository
        .run(&["diff", "--cached", "--quiet", snapshot])
        .await?
        .successful()
    {
        return Err(laravel::Error::msg(
            "The folder changed after Loom's Snapshot for this Merge, so Loom wrote nothing into it. \
             Merge again to retry: Loom brings the new changes in first.",
        ));
    }

    let to = before_writing.await?;
    repository.write(snapshot, &to).await
}

/// Removes Loom's repository for a Folder Project that left Loom. The folder itself is untouched.
pub async fn forget(project: &Project) {
    let Ok(repository) = Repository::of(project) else {
        return;
    };

    let _ = repository.run(&["fsmonitor--daemon", "stop"]).await;
    let _ = tokio::fs::remove_dir_all(repository.git_dir).await;
}

/// The folders one level inside `path`, relative to `root`, that a Snapshot of the root could hold,
/// for choosing what it holds. A path that leads outside the root, by `..`, from a drive or
/// through a link, is refused.
pub async fn folders_to_offer(root: &str, path: &str, timeout: Duration) -> Result<Vec<String>, String> {
    const LEFT_OUT: &str = "Loom leaves this folder out of every Snapshot.";

    if !Path::new(root).is_absolute() {
        return Err("Give the Project folder's full path.".to_owned());
    }

    let outside = || "Only folders inside the Project can be chosen.".to_owned();

    if !path.is_empty() && !project_config::names_a_path_inside(path) {
        return Err(outside());
    }

    let relative = project_config::tidy_paths(&[path.to_owned()]).concat();

    if let (Ok(real_root), Ok(real)) = (
        std::fs::canonicalize(root),
        std::fs::canonicalize(Path::new(root).join(&relative)),
    ) && !real.starts_with(&real_root)
    {
        return Err(outside());
    }

    if offered(&relative).is_none() {
        return Err(LEFT_OUT.to_owned());
    }

    let folders = folders::list(&Path::new(root).join(&relative).to_string_lossy(), timeout).await?;
    let prefix = if relative.is_empty() {
        String::new()
    } else {
        format!("{relative}/")
    };
    let mut asked: Vec<String> = folders
        .iter()
        .filter_map(|name| offered(&format!("{prefix}{name}")))
        .collect();
    if !relative.is_empty() {
        asked.push(prefix.clone());
    }

    let ignore = project_config::ignore_patterns(Path::new(root)).await;
    let left_out = left_out(root, &ignore, &asked)
        .await
        .map_err(|error| error.to_string())?;

    if left_out.contains(&prefix) {
        return Err(LEFT_OUT.to_owned());
    }

    Ok(folders
        .into_iter()
        .filter(|name| offered(&format!("{prefix}{name}")).is_some_and(|folder| !left_out.contains(&folder)))
        .collect())
}

/// The folder as `check-ignore` is asked about it, unless no Snapshot could hold it. `.loom` is
/// never offered either: it holds the Project's settings, which Loom reads from the folder itself.
fn offered(folder: &str) -> Option<String> {
    let loom_settings = folder.split('/').any(|part| part.eq_ignore_ascii_case(".loom"));

    (!never_holds(folder) && !loom_settings).then(|| format!("{folder}/"))
}

/// Which of the given folders, relative to `folder` and each ending in `/`, a Snapshot of it would
/// leave out: what `.gitignore` files, the `ignore` patterns and Loom itself leave out. Asks git in
/// a throwaway repository, so the answer is git's own and the folder's repository is never touched.
async fn left_out(folder: &str, ignore: &[String], paths: &[String]) -> laravel::Result<Vec<String>> {
    if paths.is_empty() {
        return Ok(Vec::new());
    }

    let scratch = std::env::temp_dir().join(format!("loom-ignore-{}", laravel::str::random(12).to_lowercase()));
    let git_dir = scratch.display().to_string();
    let repository = Repository {
        git_dir: &git_dir,
        folder,
    };
    let answer = async {
        repository.output(&["init", "-q"]).await?;
        write_exclude(&scratch, ignore).await?;
        let checked = repository
            .run(&with(&["check-ignore", "--no-index", "--"], paths))
            .await?;

        // check-ignore exits with 1 when it leaves nothing out.
        if !matches!(checked.exit_code(), Some(0 | 1)) {
            return Err(laravel::Error::msg(checked.error_output().trim().to_owned()));
        }

        laravel::Result::Ok(checked.output().lines().map(str::to_owned).collect())
    }
    .await;
    let _ = tokio::fs::remove_dir_all(&scratch).await;

    answer
}

async fn write_exclude(git_dir: &Path, ignore: &[String]) -> std::io::Result<()> {
    let exclude: Vec<String> = NEVER_HELD
        .iter()
        .map(|left_out| format!("{left_out}/"))
        .chain(ignore.iter().cloned())
        .collect();
    tokio::fs::create_dir_all(git_dir.join("info")).await?;
    tokio::fs::write(git_dir.join("info").join("exclude"), exclude.join("\n") + "\n").await
}

async fn lock(project_id: i64) -> laravel::Result<tokio::sync::OwnedMutexGuard<()>> {
    let locks = laravel::resolve::<SnapshotLocks>().await?;
    let lock = Arc::clone(
        locks
            .locks
            .lock()
            .expect("snapshot locks")
            .entry(project_id)
            .or_default(),
    );

    Ok(lock.lock_owned().await)
}

struct Repository<'a> {
    git_dir: &'a str,
    folder: &'a str,
}

impl<'a> Repository<'a> {
    fn of(project: &'a Project) -> laravel::Result<Self> {
        let git_dir = project
            .git_dir
            .as_deref()
            .ok_or_else(|| laravel::Error::msg(format!("{} is no Folder Project", project.path)))?;

        Ok(Repository {
            git_dir,
            folder: &project.path,
        })
    }

    async fn run<S: AsRef<str>>(&self, arguments: &[S]) -> laravel::Result<ProcessResult> {
        let command: Vec<&str> = ["git", "--git-dir", self.git_dir, "--work-tree", self.folder]
            .into_iter()
            .chain(git::AS_LOOM)
            .chain(arguments.iter().map(AsRef::as_ref))
            .collect();

        Process::new(command)
            .path(self.folder)
            .timeout(60.minutes())
            .run()
            .await
    }

    async fn output<S: AsRef<str>>(&self, arguments: &[S]) -> laravel::Result<String> {
        Ok(self
            .run(arguments)
            .await?
            .ensure_successful()?
            .output()
            .trim()
            .to_owned())
    }

    /// Creates the repository the first time, and writes what every Snapshot leaves out.
    async fn prepare(&self, config: &ProjectConfig) -> laravel::Result<()> {
        let git_dir = Path::new(self.git_dir);

        if !git_dir.join("HEAD").is_file() {
            tokio::fs::create_dir_all(git_dir).await?;
            self.output(&["init", "-q", "-b", &config.base_branch]).await?;

            // The folder's files are kept byte for byte, and Loom's commits never ask to be signed.
            for (key, value) in [
                ("core.autocrlf", "false"),
                ("core.safecrlf", "false"),
                ("core.longpaths", "true"),
                ("core.untrackedCache", "true"),
                ("commit.gpgsign", "false"),
            ] {
                self.output(&["config", key, value]).await?;
            }

            // git's own file-system monitor only runs on Windows and macOS.
            if cfg!(any(windows, target_os = "macos")) && laravel::config().section::<Loom>().fsmonitor {
                self.output(&["config", "core.fsmonitor", "true"]).await?;
            }
        }

        // `init` records the folder as the work tree of every Worktree too, so the Worktrees of
        // Efforts would see the folder instead of their own files. Each command names it instead.
        let _ = self.run(&["config", "--unset", "core.worktree"]).await;

        write_exclude(git_dir, &config.ignore).await?;

        Ok(())
    }

    /// Brings the index to the configured paths as they are in the folder now.
    async fn stage(&self, config: &ProjectConfig) -> laravel::Result<()> {
        if config.snapshot_paths.is_empty() {
            self.output(&["add", "--all", "--", ":/"]).await?;
        } else {
            let (present, gone): (Vec<&String>, Vec<&String>) = config
                .snapshot_paths
                .iter()
                .partition(|path| Path::new(self.folder).join(path).exists());

            if !present.is_empty() {
                let present: Vec<String> = present.iter().map(|path| format!(":(top,literal){path}")).collect();
                self.output(&with(&["add", "--all", "--"], &present)).await?;
            }

            // What a narrower set of paths no longer covers leaves the Snapshot, as does a path
            // that is gone from the folder.
            let outside: Vec<String> = std::iter::once(":/".to_owned())
                .chain(present.iter().map(|path| format!(":(top,literal,exclude){path}")))
                .collect();
            self.output(&with(
                &["rm", "-r", "-q", "--cached", "--ignore-unmatch", "--"],
                &outside,
            ))
            .await?;

            if !gone.is_empty() {
                let gone: Vec<String> = gone.iter().map(|path| format!(":(top,literal){path}")).collect();
                self.output(&with(&["rm", "-r", "-q", "--cached", "--ignore-unmatch", "--"], &gone))
                    .await?;
            }
        }

        // Files a Snapshot once held that the ignore rules now leave out.
        let ignored = self
            .output(&["ls-files", "-z", "--cached", "--ignored", "--exclude-standard"])
            .await?;
        let ignored: Vec<String> = ignored
            .split('\0')
            .filter(|path| !path.is_empty())
            .map(|path| format!(":(top,literal){path}"))
            .collect();

        if !ignored.is_empty() {
            self.output(&with(&["rm", "-q", "--cached", "--"], &ignored)).await?;
        }

        Ok(())
    }

    async fn commit(&self, branch: &str) -> laravel::Result<()> {
        let has_head = self
            .run(&["rev-parse", "--verify", "--quiet", "HEAD"])
            .await?
            .successful();

        if has_head && self.run(&["diff", "--cached", "--quiet"]).await?.successful() {
            return Ok(());
        }

        let message = format!("Snapshot of {}", self.folder);
        self.output(&["commit", "-q", "--allow-empty", "--no-verify", "-m", &message])
            .await?;

        // A Base branch named after the first Snapshot moves the Snapshots onto it.
        let current = self.output(&["branch", "--show-current"]).await?;

        if current != branch {
            self.output(&["branch", "-M", branch]).await?;
        }

        Ok(())
    }
}

impl Repository<'_> {
    /// Brings the folder's files to `to` wherever it differs from `from`.
    async fn write(&self, from: &str, to: &str) -> laravel::Result<()> {
        let changes = self
            .output(&["diff", "--name-status", "--no-renames", "-z", from, to])
            .await?;
        let mut fields = changes.split('\0').filter(|field| !field.is_empty());
        let (mut written, mut removed) = (Vec::new(), Vec::new());

        while let (Some(status), Some(path)) = (fields.next(), fields.next()) {
            if status == "D" {
                removed.push(path);
            } else {
                written.push(path);
            }
        }

        if !written.is_empty() {
            let list = std::env::temp_dir().join(format!("loom-paths-{}", laravel::str::random(12)));
            tokio::fs::write(&list, written.join("\0")).await?;
            let list_argument = format!("--pathspec-from-file={}", list.display());
            let checked_out = self
                .output(&[
                    "--literal-pathspecs",
                    "checkout",
                    to,
                    &list_argument,
                    "--pathspec-file-nul",
                ])
                .await;
            let _ = tokio::fs::remove_file(&list).await;
            checked_out?;
        }

        let folder = Path::new(self.folder);

        for path in removed {
            let file = folder.join(path);

            match tokio::fs::remove_file(&file).await {
                Err(error) if error.kind() != std::io::ErrorKind::NotFound => return Err(error.into()),
                _ => {}
            }

            // git keeps no empty folders, so neither does the folder once its last file went.
            let mut parent = file.parent();
            while let Some(dir) = parent.filter(|dir| *dir != folder) {
                if tokio::fs::remove_dir(dir).await.is_err() {
                    break;
                }
                parent = dir.parent();
            }
        }

        Ok(())
    }
}

fn with(arguments: &[&str], paths: &[String]) -> Vec<String> {
    arguments
        .iter()
        .map(|argument| (*argument).to_owned())
        .chain(paths.iter().cloned())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_path_within_a_folder_must_be_inside_it() {
        assert!(is_within("src/app", "src"));
        assert!(is_within("SRC", "src"));
        assert!(!is_within("srcs", "src"));
        assert!(!is_within("src", "src/app"));
    }

    #[test]
    fn version_control_metadata_is_never_held_anywhere_and_loom_worktrees_only_at_the_root() {
        for left_out in [
            ".svn",
            "src/.svn",
            ".git",
            "lib/.GIT/objects",
            ".loom/worktrees",
            ".loom/worktrees/x",
        ] {
            assert!(never_holds(left_out), "{left_out}");
        }

        for held in ["src", ".loom", ".loom/gates", "src/.loom/worktrees", ".svnignore"] {
            assert!(!never_holds(held), "{held}");
        }
    }
}
