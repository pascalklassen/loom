use std::collections::HashSet;
use std::path::{Path, PathBuf};

use laravel::config::Section;
use laravel::console::{Console, command};
use laravel::model::{create, update};

use crate::config::loom::Loom;
use crate::console::theme;
use crate::models::{Profile, Session, UsageSample, User};

/// What `--from` copies into a new Profile: its setup, never its login, Sessions or history.
const SETUP: [&str; 4] = ["settings.json", "CLAUDE.md", "skills", "plugins"];

/// Add a Profile, either in a config dir of its own or by adopting one that is already logged in.
#[command("profile:add")]
pub async fn add(
    /// What to call the Profile. You can rename it later.
    name: String,
    /// Adopt this existing config dir, such as ~/.claude, instead of making a new one.
    #[arg(long)]
    dir: Option<PathBuf>,
    /// Copy settings, CLAUDE.md, skills and plugins from this Profile.
    #[arg(long, value_name = "PROFILE")]
    from: Option<String>,
    console: &mut Console,
    loom: Section<Loom>,
) -> laravel::Result<u8> {
    theme::weave(console);
    let name = name.trim().to_owned();

    if dir.is_some() && from.is_some() {
        console.error("An adopted config dir keeps its own setup, so --from can't be used with --dir.");
        return Ok(1);
    }

    let user = User::find_implicit().await?;

    if Profile::named(user.id, &name).await?.is_some() {
        console.error(format!("There is already a Profile called {name}."));
        return Ok(1);
    }

    let source = match &from {
        Some(from) => match Profile::named(user.id, from).await? {
            Some(source) => Some(source),
            None => {
                console.error(format!("There is no Profile called {from}."));
                return Ok(1);
            }
        },
        None => None,
    };

    let adopted = dir.is_some();
    let first = Profile::of(user.id).await?.is_empty();

    let profile = match dir {
        Some(dir) => {
            if !dir.is_dir() {
                console.error(format!("{} is not a folder.", dir.display()));
                return Ok(1);
            }

            let config_dir = std::path::absolute(dir)?.display().to_string();

            if let Some(owner) = Profile::first_where(Profile::config_dir.eq(&config_dir)).await? {
                console.error(format!("{config_dir} already belongs to {}.", owner.name));
                return Ok(1);
            }

            create!(Profile {
                user_id: user.id,
                name: name.as_str(),
                config_dir: config_dir,
                current: first,
            })
            .await?
        }
        None => {
            let profiles = loom.home_path().join("profiles");

            // The folder is named after the id, so renaming the Profile never moves it. Without
            // its folder the Profile is never registered.
            let id = laravel::db::transaction(async |_| {
                let profile = create!(Profile {
                    user_id: user.id,
                    name: name.as_str(),
                    config_dir: laravel::str::uuid().to_string(),
                    current: first,
                })
                .await?;
                let dir = std::path::absolute(profiles.join(profile.id.to_string()))?;
                std::fs::create_dir_all(&dir)?;
                update!(Profile::query().filter(Profile::id.eq(profile.id)) { config_dir: dir.display().to_string() })
                    .await?;

                Ok(profile.id)
            })
            .await?;

            Profile::find_or_fail(id).await?
        }
    };

    if let Some(source) = source {
        copy_setup(Path::new(&source.config_dir), Path::new(&profile.config_dir))?;
    }

    let claimed = claim_sessions(&profile).await?;

    if first {
        // Samples from before Profiles existed were taken under the dir Loom then ran with.
        update!(UsageSample::query().filter(UsageSample::profile_id.is_null()) { profile_id: profile.id }).await?;
    }

    console.success(format!("Added {} at {}.", profile.name, profile.config_dir));

    if claimed > 0 {
        console.info(format!("{claimed} earlier Sessions now belong to {}.", profile.name));
    }

    if !adopted
        && console
            .confirm(format!("Start Claude Code to log in to {name} now?"))
            .default(true)
            .await?
    {
        log_in(&loom.claude_bin, &profile)?;
    }

    Ok(0)
}

/// Make one of the desktop's Profiles the one new Sessions start under, in Loom and in the terminal.
#[command("profile:use")]
pub async fn use_profile(
    /// The Profile to switch to.
    name: String,
    console: &mut Console,
) -> laravel::Result<u8> {
    theme::weave(console);

    let user = User::find_implicit().await?;

    let Some(profile) = Profile::named(user.id, &name).await? else {
        console.error(format!("There is no Profile called {name}."));
        return Ok(1);
    };

    profile.make_current().await?;
    console.success(format!("New Sessions now start under {name}."));

    Ok(0)
}

/// List the desktop's Profiles.
#[command("profile:list")]
pub async fn list(console: &mut Console) -> laravel::Result<u8> {
    let profiles = Profile::of(User::find_implicit().await?.id).await?;

    console.table(
        ["Profile", "Current", "Config dir"],
        profiles.iter().map(|profile| {
            [
                profile.name.clone(),
                if profile.current { "yes" } else { "" }.to_owned(),
                profile.config_dir.clone(),
            ]
        }),
    );

    Ok(0)
}

/// Print the config dir of the Current Profile, or of the Profile named, for CLAUDE_CONFIG_DIR.
#[command("profile:path")]
pub async fn path(
    /// A Profile to use instead of the Current Profile.
    name: Option<String>,
    console: &mut Console,
) -> laravel::Result<u8> {
    let user = User::find_implicit().await?;
    let profile = match name.filter(|name| !name.trim().is_empty()) {
        Some(name) => Profile::named(user.id, name.trim()).await?,
        None => Profile::find_current(user.id).await?,
    };

    match profile {
        Some(profile) => {
            console.line(profile.config_dir);
            Ok(0)
        }
        None => Ok(1),
    }
}

/// Gives the Profile the Sessions from before Profiles existed whose conversation its config dir
/// holds, so they continue under it.
async fn claim_sessions(profile: &Profile) -> laravel::Result<usize> {
    let held = held_conversations(&Path::new(&profile.config_dir).join("projects"));
    let mut claimed = 0;

    for session in Session::query().filter(Session::profile_id.is_null()).get().await? {
        if held.contains(&session.claude_session_id) {
            update!(Session::query().filter(Session::id.eq(session.id)) { profile_id: profile.id }).await?;
            claimed += 1;
        }
    }

    Ok(claimed)
}

/// The ids of the conversations Claude Code keeps under `projects`, one folder per working
/// directory and one file per conversation.
fn held_conversations(projects: &Path) -> HashSet<String> {
    let Ok(folders) = std::fs::read_dir(projects) else {
        return HashSet::new();
    };

    folders
        .flatten()
        .filter_map(|folder| std::fs::read_dir(folder.path()).ok())
        .flatten()
        .flatten()
        .map(|file| file.path())
        .filter(|file| file.extension().is_some_and(|extension| extension == "jsonl"))
        .filter_map(|file| file.file_stem().map(|stem| stem.to_string_lossy().into_owned()))
        .collect()
}

fn copy_setup(from: &Path, to: &Path) -> std::io::Result<()> {
    for entry in SETUP {
        let source = from.join(entry);

        if source.is_dir() {
            copy_dir(&source, &to.join(entry))?;
        } else if source.is_file() {
            std::fs::copy(&source, to.join(entry))?;
        }
    }

    repoint_plugins(from, to)
}

fn copy_dir(from: &Path, to: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(to)?;

    for entry in std::fs::read_dir(from)? {
        let entry = entry?;
        let target = to.join(entry.file_name());

        if entry.file_type()?.is_dir() {
            copy_dir(&entry.path(), &target)?;
        } else {
            std::fs::copy(entry.path(), target)?;
        }
    }

    Ok(())
}

/// Claude Code records each plugin's install path in full, so the copied records would still
/// point into the other Profile's config dir.
fn repoint_plugins(from: &Path, to: &Path) -> std::io::Result<()> {
    let Ok(records) = std::fs::read_dir(to.join("plugins")) else {
        return Ok(());
    };
    let escaped = |path: &Path| path.display().to_string().replace('\\', "\\\\");

    for record in records.flatten() {
        let path = record.path();

        if path.extension().is_none_or(|extension| extension != "json") {
            continue;
        }

        let contents = std::fs::read_to_string(&path)?;
        std::fs::write(&path, contents.replace(&escaped(from), &escaped(to)))?;
    }

    Ok(())
}

/// Starts Claude Code in the Profile's empty config dir, where it asks the user to log in first.
fn log_in(claude_bin: &str, profile: &Profile) -> std::io::Result<()> {
    std::process::Command::new(claude_bin)
        .env("CLAUDE_CONFIG_DIR", &profile.config_dir)
        .status()?;

    Ok(())
}
