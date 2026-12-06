use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::sync::atomic::{AtomicU32, Ordering};

use laravel::Application;
use laravel::foundation::ApplicationBuilder;
use laravel::testing::prelude::*;

const DATABASES: &str = "storage/app/testing";

static TEMPLATE: OnceLock<PathBuf> = OnceLock::new();
static NEXT_DATABASE: AtomicU32 = AtomicU32::new(0);

/// Create a fresh application for tests, with a database of its own.
///
/// The framework's `refresh_database` can't be used here: on Windows it builds a URL from the
/// database file's path, and a drive letter makes that URL unparseable. So the migrations run once
/// per test binary into a template file, and every test gets a copy of it.
pub fn create() -> Application {
    create_with([])
}

/// Like [`create`], with variables of the test's own on top.
pub fn create_with<const N: usize>(envs: [(&str, String); N]) -> Application {
    configure()
        .with_env("DATABASE_URL", database())
        .with_envs(envs)
        .create()
}

/// A fresh copy of the migrated template database, as a URL from the checkout.
pub fn database() -> String {
    let directory = Path::new(env!("CARGO_MANIFEST_DIR")).join(DATABASES);
    let template = TEMPLATE.get_or_init(|| migrated_template(&directory));
    let name = format!(
        "test-{}-{}.sqlite",
        std::process::id(),
        NEXT_DATABASE.fetch_add(1, Ordering::Relaxed)
    );

    std::fs::copy(template, directory.join(&name)).expect("copy the template database");

    format!("sqlite://{DATABASES}/{name}?mode=rw&busy_timeout=5000")
}

/// A path of the test's own in the temp folder, for a repository or a Folder Project; not yet made.
///
/// A test has no hook to clean up after it, and Windows won't remove a folder that a child process
/// still holds, so each test binary keeps its paths in a folder named after its process, and the
/// first to ask removes the folders of binaries that have exited.
pub fn temp_path(name: &str) -> PathBuf {
    static FOLDER: OnceLock<PathBuf> = OnceLock::new();
    let folder = FOLDER.get_or_init(temp_folder_of_this_binary);

    folder.join(format!("{name}-{}", laravel::str::random(8)))
}

fn temp_folder_of_this_binary() -> PathBuf {
    let folders = std::env::temp_dir().join("loom-tests");

    for entry in std::fs::read_dir(&folders).into_iter().flatten().flatten() {
        let exited = entry
            .file_name()
            .to_str()
            .and_then(|name| name.parse().ok())
            .is_some_and(|pid| !crate::running::is_alive(pid));

        if exited {
            let _ = std::fs::remove_dir_all(entry.path());
        }
    }

    folders.join(std::process::id().to_string())
}

/// What every test application runs with. Tests that run the `loom` binary give it these too.
pub const ENV: [(&str, &str); 26] = [
    ("APP_ENV", "testing"),
    // A key of the tests' own, so they run in a checkout that has no `.env`, such as a Worktree.
    ("APP_KEY", "base64:BBs/CvuPW5/jj8XKTiPpabiunUxCGtyU9vgiAXZXa6A="),
    ("APP_DEBUG", "true"),
    ("BCRYPT_ROUNDS", "4"),
    ("BROADCAST_CONNECTION", "discard"),
    ("CACHE_STORE", "memory"),
    ("FEATURE_STORE", "memory"),
    ("INERTIA_SSR", "false"),
    ("MAIL_MAILER", "log"),
    ("OTEL_SDK_DISABLED", "true"),
    ("QUEUE_CONNECTION", "sync"),
    ("SEARCH_ENGINE", "database"),
    ("SESSION_DRIVER", "memory"),
    ("SMS_SENDER", "log"),
    ("WORKFLOW_STORE", "memory"),
    // Tests drive a scripted stand-in for Claude Code, never the real one.
    ("LOOM_CLAUDE_BIN", "node"),
    (
        "LOOM_CLAUDE_SCRIPT",
        concat!(env!("CARGO_MANIFEST_DIR"), "/tests/support/fake-claude.mjs"),
    ),
    // And for SVN's command-line client, which a test machine may not have.
    ("LOOM_SVN_BIN", "node"),
    (
        "LOOM_SVN_SCRIPT",
        concat!(env!("CARGO_MANIFEST_DIR"), "/tests/support/fake-svn.mjs"),
    ),
    // And for the GitHub CLI, which keeps a repository's GitHub in a file of its git folder.
    ("LOOM_GH_BIN", "node"),
    (
        "LOOM_GH_SCRIPT",
        concat!(env!("CARGO_MANIFEST_DIR"), "/tests/support/fake-gh.mjs"),
    ),
    // A Gate run by a Loom that `loom start` or the desktop app launched inherits these from it.
    ("LOOM_DETACHED", "false"),
    ("LOOM_INSTALLED", "false"),
    // A file-system monitor daemon per test folder would outlive the tests.
    ("LOOM_FSMONITOR", "false"),
    // Asking the real Defender would run PowerShell for every test.
    ("LOOM_DEFENDER", "false"),
    (
        "LOOM_HOME",
        concat!(env!("CARGO_MANIFEST_DIR"), "/storage/app/testing/home"),
    ),
];

pub fn configure() -> ApplicationBuilder {
    crate::configure()
        .for_testing(env!("CARGO_MANIFEST_DIR"))
        .with_envs(ENV)
}

fn migrated_template(directory: &Path) -> PathBuf {
    std::fs::create_dir_all(directory).expect("create the test database directory");

    // Databases left by test binaries that have exited.
    for entry in std::fs::read_dir(directory).into_iter().flatten().flatten() {
        if entry
            .path()
            .extension()
            .is_some_and(|extension| extension == "sqlite" || extension == "sqlite-journal")
        {
            let _ = std::fs::remove_file(entry.path());
        }
    }

    let name = format!("template-{}.sqlite", std::process::id());
    let url = format!("sqlite://{DATABASES}/{name}?mode=rwc");

    // `create` is called from inside a test's runtime, which can't be blocked on.
    std::thread::spawn(move || {
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .expect("a runtime");

        runtime.block_on(async {
            let app = configure().with_env("DATABASE_URL", url).create();

            app.command("migrate").await.assert_successful();
        });
    })
    .join()
    .expect("migrate the template database");

    directory.join(name)
}
