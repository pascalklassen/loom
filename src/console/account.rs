use std::collections::HashSet;
use std::path::{Path, PathBuf};

use laravel::config::Section;
use laravel::console::{Console, command};
use laravel::model::{create, update};

use crate::config::loom::Loom;
use crate::console::theme;
use crate::models::{Account, Session, UsageSample};

/// What `--from` copies into a new Account: its setup, never its login, Sessions or history.
const SETUP: [&str; 4] = ["settings.json", "CLAUDE.md", "skills", "plugins"];

/// Add an Account, either in a config dir of its own or by adopting one that is already logged in.
#[command("account:add")]
pub async fn add(
    /// What to call the Account. You can rename it later.
    name: String,
    /// Adopt this existing config dir, such as ~/.claude, instead of making a new one.
    #[arg(long)]
    dir: Option<PathBuf>,
    /// Copy settings, CLAUDE.md, skills and plugins from this Account.
    #[arg(long, value_name = "ACCOUNT")]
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

    if Account::first_where(Account::name.eq(&name)).await?.is_some() {
        console.error(format!("There is already an Account called {name}."));
        return Ok(1);
    }

    let source = match &from {
        Some(from) => match Account::first_where(Account::name.eq(from)).await? {
            Some(source) => Some(source),
            None => {
                console.error(format!("There is no Account called {from}."));
                return Ok(1);
            }
        },
        None => None,
    };

    let adopted = dir.is_some();
    let first = Account::query().count().await? == 0;

    let account = match dir {
        Some(dir) => {
            if !dir.is_dir() {
                console.error(format!("{} is not a folder.", dir.display()));
                return Ok(1);
            }

            let config_dir = std::path::absolute(dir)?.display().to_string();

            if let Some(owner) = Account::first_where(Account::config_dir.eq(&config_dir)).await? {
                console.error(format!("{config_dir} already belongs to {}.", owner.name));
                return Ok(1);
            }

            create!(Account {
                name: name.as_str(),
                config_dir: config_dir,
                current: first,
            })
            .await?
        }
        None => {
            let accounts = loom.home_path().join("accounts");

            // The folder is named after the id, so renaming the Account never moves it. Without
            // its folder the Account is never registered.
            let id = laravel::db::transaction(async |_| {
                let account = create!(Account {
                    name: name.as_str(),
                    config_dir: laravel::str::uuid().to_string(),
                    current: first,
                })
                .await?;
                let dir = std::path::absolute(accounts.join(account.id.to_string()))?;
                std::fs::create_dir_all(&dir)?;
                update!(Account::query().filter(Account::id.eq(account.id)) { config_dir: dir.display().to_string() })
                    .await?;

                Ok(account.id)
            })
            .await?;

            Account::find_or_fail(id).await?
        }
    };

    if let Some(source) = source {
        copy_setup(Path::new(&source.config_dir), Path::new(&account.config_dir))?;
    }

    let claimed = claim_sessions(&account).await?;

    if first {
        // Samples from before Accounts existed were taken under the dir Loom then ran with.
        update!(UsageSample::query().filter(UsageSample::account_id.is_null()) { account_id: account.id }).await?;
    }

    console.success(format!("Added {} at {}.", account.name, account.config_dir));

    if claimed > 0 {
        console.info(format!("{claimed} earlier Sessions now belong to {}.", account.name));
    }

    if !adopted
        && console
            .confirm(format!("Start Claude Code to log in to {name} now?"))
            .default(true)
            .await?
    {
        log_in(&loom.claude_bin, &account)?;
    }

    Ok(0)
}

/// Make an Account the one new Sessions start under, in Loom and in the terminal.
#[command("account:use")]
pub async fn use_account(
    /// The Account to switch to.
    name: String,
    console: &mut Console,
) -> laravel::Result<u8> {
    theme::weave(console);

    let Some(account) = Account::first_where(Account::name.eq(&name)).await? else {
        console.error(format!("There is no Account called {name}."));
        return Ok(1);
    };

    account.make_current().await?;
    console.success(format!("New Sessions now start under {name}."));

    Ok(0)
}

/// List the Accounts.
#[command("account:list")]
pub async fn list(console: &mut Console) -> laravel::Result<u8> {
    let accounts = Account::query().order_by(Account::name.asc()).get().await?;

    console.table(
        ["Account", "Current", "Config dir"],
        accounts.iter().map(|account| {
            [
                account.name.clone(),
                if account.current { "yes" } else { "" }.to_owned(),
                account.config_dir.clone(),
            ]
        }),
    );

    Ok(0)
}

/// Print the config dir of the Current Account, or of the Account named, for CLAUDE_CONFIG_DIR.
#[command("account:path")]
pub async fn path(
    /// An Account to use instead of the Current Account.
    name: Option<String>,
    console: &mut Console,
) -> laravel::Result<u8> {
    let account = match name.filter(|name| !name.trim().is_empty()) {
        Some(name) => Account::first_where(Account::name.eq(name.trim())).await?,
        None => Account::find_current().await?,
    };

    match account {
        Some(account) => {
            console.line(account.config_dir);
            Ok(0)
        }
        None => Ok(1),
    }
}

/// Gives the Account the Sessions from before Accounts existed whose conversation its config dir
/// holds, so they continue under it.
async fn claim_sessions(account: &Account) -> laravel::Result<usize> {
    let held = held_conversations(&Path::new(&account.config_dir).join("projects"));
    let mut claimed = 0;

    for session in Session::query().filter(Session::account_id.is_null()).get().await? {
        if held.contains(&session.claude_session_id) {
            update!(Session::query().filter(Session::id.eq(session.id)) { account_id: account.id }).await?;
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
/// point into the other Account's config dir.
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

/// Starts Claude Code in the Account's empty config dir, where it asks the user to log in first.
fn log_in(claude_bin: &str, account: &Account) -> std::io::Result<()> {
    std::process::Command::new(claude_bin)
        .env("CLAUDE_CONFIG_DIR", &account.config_dir)
        .status()?;

    Ok(())
}
