//! Defender exclusions: Microsoft Defender scans every file as it is written, and the builds and
//! Gates in a Project's Worktrees write tens of thousands, so a Desktop Loom offers once for each
//! Project to leave its Worktrees and Loom's home out of those scans. Only an administrator may, so
//! Loom asks through Windows' own prompt, and never excludes anything the user didn't agree to
//! (ADR 0011).

use std::path::{Path, PathBuf};
use std::sync::Arc;

use laravel::container::singleton;
use laravel::model::update;
use laravel::prelude::*;
use laravel::process::Process;
use serde_json::{Value, json};
use tokio::sync::OnceCell;

use crate::config::loom::Loom;
use crate::models::Project;
use crate::models::project::defender_exclusion;
use crate::sessions::SessionHub;

pub struct Defender {
    /// Whether Defender scans files as they are written, once Loom has asked.
    scanning: Arc<OnceCell<bool>>,
}

/// Asking Defender takes PowerShell a moment, so Loom asks beside the first page it shows and
/// offers nothing until it knows.
#[singleton]
async fn defender() -> laravel::Result<Defender> {
    let scanning = Arc::new(OnceCell::new());
    let config = laravel::config().section::<Loom>().clone();

    if config.defender && (cfg!(windows) || config.defender_script.is_some()) {
        let answer = Arc::clone(&scanning);

        laravel::task::spawn(async move {
            let on = defender_says(&config, &["status"]).await.is_ok_and(|said| said == "on");
            let _ = answer.set(on);

            if on {
                announce().await;
            }
        });
    } else {
        let _ = scanning.set(false);
    }

    Ok(Defender { scanning })
}

impl Defender {
    /// The Projects Loom hasn't yet offered to exclude, as pages show the offer, or none while
    /// Defender doesn't scan as files are written.
    pub async fn shown(&self) -> laravel::Result<Value> {
        if self.scanning.get() != Some(&true) {
            return Ok(Value::Null);
        }

        let names: Vec<String> = not_yet_asked().await?.into_iter().map(|project| project.name).collect();

        Ok(if names.is_empty() {
            Value::Null
        } else {
            json!({ "projects": names })
        })
    }

    /// Excludes the Worktrees of the Projects not yet asked about, and Loom's home, once the user
    /// lets Windows run it as an administrator.
    pub async fn exclude(&self) -> laravel::Result<()> {
        let projects = not_yet_asked().await?;

        if projects.is_empty() {
            return Ok(());
        }

        let config = laravel::config().section::<Loom>().clone();
        let mut paths = vec![std::path::absolute(config.home_path())?];

        for project in projects.iter().filter(|project| !project.is_folder()) {
            // A Folder Project's Worktrees are in Loom's home already.
            paths.push(std::path::absolute(
                Path::new(&project.path).join(".loom").join("worktrees"),
            )?);
        }

        let refused = match exclude(&config, &paths).await? {
            Some(0) => None,
            None => Some("Windows didn't get your permission, so Defender still scans these Projects' Worktrees.".to_owned()),
            Some(3) => Some(
                "Defender kept scanning some of these folders, as a policy of the organisation managing this PC may require."
                    .to_owned(),
            ),
            Some(code) => Some(format!("Defender refused to exclude the folders (exit code {code}).")),
        };

        if let Some(refused) = refused {
            return Err(laravel::Error::msg(refused));
        }

        record(&projects, defender_exclusion::EXCLUDED).await
    }

    /// The user would rather Defender kept scanning the Projects not yet asked about.
    pub async fn decline(&self) -> laravel::Result<()> {
        record(&not_yet_asked().await?, defender_exclusion::DECLINED).await
    }
}

async fn not_yet_asked() -> laravel::Result<Vec<Project>> {
    Project::query()
        .filter(Project::defender_exclusion.is_null())
        .order_by(Project::name.asc())
        .get()
        .await
}

async fn record(projects: &[Project], answer: &str) -> laravel::Result<()> {
    let ids: Vec<i64> = projects.iter().map(|project| project.id).collect();

    update!(Project::query().filter(Project::id.is_in(ids)) {
        defender_exclusion: Some(answer.to_owned())
    })
    .await?;

    announce().await;
    Ok(())
}

async fn announce() {
    if let Ok(hub) = laravel::resolve::<SessionHub>().await {
        hub.changed("loom", 0, None);
    }
}

/// Loom's own script, or the one standing in for it, and how PowerShell runs Loom's own.
fn script(config: &Loom, action: &str) -> Vec<String> {
    let script = match &config.defender_script {
        Some(stand_in) => return vec![stand_in.clone(), action.to_owned()],
        None => laravel::config().app.base_path.join("resources/scripts/defender.ps1"),
    };

    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File"]
        .into_iter()
        .map(str::to_owned)
        .chain([script.display().to_string(), action.to_owned()])
        .collect()
}

/// What Defender's script prints for `arguments`, run as the user.
async fn defender_says(config: &Loom, arguments: &[&str]) -> laravel::Result<String> {
    let command: Vec<String> = std::iter::once(config.defender_bin.clone())
        .chain(script(config, arguments[0]))
        .chain(arguments[1..].iter().map(|argument| (*argument).to_owned()))
        .collect();

    let result = Process::new(command)
        .timeout(30.seconds())
        .run()
        .await?
        .ensure_successful()?;

    Ok(result.output().trim().to_owned())
}

/// Runs Defender's script to exclude `paths` as an administrator, and returns its exit code, or
/// none when the user refused Windows' prompt. A stand-in runs as the user, with no prompt.
async fn exclude(config: &Loom, paths: &[PathBuf]) -> laravel::Result<Option<u32>> {
    let arguments: Vec<String> = script(config, "exclude")
        .into_iter()
        .chain(paths.iter().map(|path| path.display().to_string()))
        .collect();

    if config.defender_script.is_some() {
        let command: Vec<String> = std::iter::once(config.defender_bin.clone()).chain(arguments).collect();
        let result = Process::new(command).timeout(30.seconds()).run().await?;

        return Ok(Some(result.exit_code().unwrap_or(1) as u32));
    }

    let program = config.defender_bin.clone();

    let asked = tokio::task::spawn_blocking(move || run_as_administrator(&program, &arguments))
        .await
        .map_err(|error| laravel::Error::msg(error.to_string()))?;

    Ok(asked?)
}

/// Starts `program` through Windows' prompt for an administrator and waits for it to exit.
#[cfg(windows)]
fn run_as_administrator(program: &str, arguments: &[String]) -> std::io::Result<Option<u32>> {
    use windows_sys::Win32::Foundation::{CloseHandle, ERROR_CANCELLED};
    use windows_sys::Win32::System::Threading::{GetExitCodeProcess, INFINITE, WaitForSingleObject};
    use windows_sys::Win32::UI::Shell::{SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW, ShellExecuteExW};
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_HIDE;

    let wide = |text: &str| text.encode_utf16().chain([0]).collect::<Vec<u16>>();
    // No Windows path holds a quote, but one that ends in a backslash would escape the closing one.
    let quoted: Vec<String> = arguments
        .iter()
        .map(|argument| format!("\"{}\"", argument.trim_end_matches('\\')))
        .collect();

    let verb = wide("runas");
    let file = wide(program);
    let parameters = wide(&quoted.join(" "));

    // SAFETY: every pointer in `info` points into a local that outlives the call, and the process
    // handle Windows returns is closed once its exit code is read.
    unsafe {
        let mut info: SHELLEXECUTEINFOW = std::mem::zeroed();
        info.cbSize = size_of::<SHELLEXECUTEINFOW>() as u32;
        info.fMask = SEE_MASK_NOCLOSEPROCESS;
        info.lpVerb = verb.as_ptr();
        info.lpFile = file.as_ptr();
        info.lpParameters = parameters.as_ptr();
        info.nShow = SW_HIDE;

        if ShellExecuteExW(&mut info) == 0 {
            let error = std::io::Error::last_os_error();

            return match error.raw_os_error() {
                Some(code) if code == ERROR_CANCELLED as i32 => Ok(None),
                _ => Err(error),
            };
        }

        let mut code = 0;
        WaitForSingleObject(info.hProcess, INFINITE);
        GetExitCodeProcess(info.hProcess, &mut code);
        CloseHandle(info.hProcess);

        Ok(Some(code))
    }
}

#[cfg(not(windows))]
fn run_as_administrator(_program: &str, _arguments: &[String]) -> std::io::Result<Option<u32>> {
    Err(std::io::Error::other("Only Windows has Microsoft Defender."))
}
