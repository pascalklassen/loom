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
    let directory = Path::new(env!("CARGO_MANIFEST_DIR")).join(DATABASES);
    let template = TEMPLATE.get_or_init(|| migrated_template(&directory));
    let name = format!(
        "test-{}-{}.sqlite",
        std::process::id(),
        NEXT_DATABASE.fetch_add(1, Ordering::Relaxed)
    );

    std::fs::copy(template, directory.join(&name)).expect("copy the template database");

    configure()
        .with_env(
            "DATABASE_URL",
            format!("sqlite://{DATABASES}/{name}?mode=rw&busy_timeout=5000"),
        )
        .create()
}

pub fn configure() -> ApplicationBuilder {
    crate::configure().for_testing(env!("CARGO_MANIFEST_DIR")).with_envs([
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
        (
            "LOOM_HOME",
            concat!(env!("CARGO_MANIFEST_DIR"), "/storage/app/testing/home"),
        ),
    ])
}

fn migrated_template(directory: &Path) -> PathBuf {
    std::fs::create_dir_all(directory).expect("create the test database directory");

    // Databases left by test binaries that have exited.
    for entry in std::fs::read_dir(directory).into_iter().flatten().flatten() {
        if entry.path().extension().is_some_and(|extension| extension == "sqlite") {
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
