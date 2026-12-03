use std::path::{Path, PathBuf};
use std::process::{Command, Output};

use app::models::Session;
use app::models::session::state;
use laravel::model::create;
use laravel::testing::prelude::*;
use serde_json::Value;

/// A `LOOM_HOME` of the test's own, since a Loom's state file lives there.
fn home(name: &str) -> PathBuf {
    let home = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("storage/app/testing/homes")
        .join(format!("{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&home);
    std::fs::create_dir_all(&home).unwrap();
    home
}

fn app_in(home: &Path) -> Application {
    app::testing::configure()
        .with_envs([
            ("LOOM_HOME", home.display().to_string()),
            ("SERVER_PORT", "7999".to_owned()),
        ])
        .create()
}

fn state_file(home: &Path) -> Option<Value> {
    let contents = std::fs::read_to_string(home.join("running.json")).ok()?;
    Some(serde_json::from_str(&contents).unwrap())
}

#[laravel::test]
async fn a_booting_loom_records_how_to_reach_and_stop_it() {
    let home = home("records");
    let app = app_in(&home);

    app.tick("record-running-loom").await.unwrap();

    let running = state_file(&home).expect("a state file");
    assert_eq!(running["pid"], std::process::id());
    assert_eq!(running["port"], 7999);
    assert!(running["token"].as_str().unwrap().len() >= 32);
}

#[laravel::test]
async fn a_loom_that_shuts_down_removes_its_state_file() {
    let home = home("forgets");
    let app = app_in(&home);
    app.tick("record-running-loom").await.unwrap();

    app.tick("forget-running-loom").await.unwrap();

    assert!(state_file(&home).is_none());
}

#[laravel::test]
async fn only_the_token_in_the_state_file_can_shut_loom_down() {
    let home = home("refuses");
    let app = app_in(&home);

    app.post("/api/shutdown").await.assert_status(403);
    app.post("/api/shutdown")
        .token("not-the-token")
        .await
        .assert_status(403);
}

/// The built `loom` binary, run as a user would from the checkout, with a home, port and database
/// of its own.
struct Loom {
    home: PathBuf,
    port: u16,
    database: String,
}

impl Loom {
    fn new(name: &str) -> Self {
        let free = std::net::TcpListener::bind("127.0.0.1:0").unwrap();

        Self {
            home: home(name),
            port: free.local_addr().unwrap().port(),
            database: format!(
                "sqlite://storage/app/testing/{name}-{}.sqlite?mode=rwc",
                std::process::id()
            ),
        }
    }

    fn run(&self, arguments: &[&str]) -> (bool, String) {
        let Output { status, stdout, stderr } = Command::new(env!("CARGO_BIN_EXE_loom"))
            .args(arguments)
            .current_dir(env!("CARGO_MANIFEST_DIR"))
            .env("LOOM_HOME", &self.home)
            .env("SERVER_PORT", self.port.to_string())
            .env("DATABASE_URL", &self.database)
            .env("APP_KEY", "base64:BBs/CvuPW5/jj8XKTiPpabiunUxCGtyU9vgiAXZXa6A=")
            .env("LOOM_CLAUDE_BIN", "node")
            .env(
                "LOOM_CLAUDE_SCRIPT",
                concat!(env!("CARGO_MANIFEST_DIR"), "/tests/support/fake-claude.mjs"),
            )
            .output()
            .unwrap();

        let output = format!(
            "{}{}",
            String::from_utf8_lossy(&stdout),
            String::from_utf8_lossy(&stderr)
        );
        (status.success(), output)
    }

    fn answers(&self) -> bool {
        std::net::TcpStream::connect(("127.0.0.1", self.port)).is_ok()
    }

    fn state_file(&self) -> Option<Value> {
        state_file(&self.home)
    }
}

impl Drop for Loom {
    fn drop(&mut self) {
        if self.answers() {
            self.run(&["stop", "-n", "--force"]);
        }
    }
}

fn app_on_e2e_database() -> Application {
    let name = format!("e2e-{}.sqlite", std::process::id());
    let _ = std::fs::remove_file(
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("storage/app/testing")
            .join(&name),
    );

    app::testing::configure()
        .with_env("DATABASE_URL", format!("sqlite://storage/app/testing/{name}?mode=rwc"))
        .create()
}

#[laravel::test(app = app_on_e2e_database)]
async fn loom_starts_in_the_background_and_stops_when_asked(app: Application) {
    let loom = Loom::new("e2e");
    app.command("migrate").await.assert_successful();

    let (stopped, output) = loom.run(&["stop", "-n"]);
    assert!(stopped, "{output}");
    assert!(output.contains("Loom isn't running"), "{output}");

    let (started, output) = loom.run(&["start", "-n"]);
    assert!(started, "{output}");
    assert!(output.contains(&format!("http://127.0.0.1:{}", loom.port)), "{output}");
    assert!(loom.answers());
    assert!(loom.state_file().is_some());

    let (started_again, output) = loom.run(&["start", "-n"]);
    assert!(started_again, "{output}");
    assert!(output.contains("already running"), "{output}");

    create!(Session {
        kind: "chat".to_owned(),
        title: "Rename the greeting".to_owned(),
        cwd: loom.home.display().to_string(),
        claude_session_id: "busy".to_owned(),
        mcp_token: "busy".to_owned(),
        state: state::WORKING.to_owned(),
        permission_mode: "default".to_owned(),
    })
    .await
    .unwrap();

    let (refused, output) = loom.run(&["stop", "-n"]);
    assert!(!refused, "{output}");
    assert!(output.contains("Rename the greeting"), "{output}");
    assert!(loom.answers());

    let (forced, output) = loom.run(&["stop", "-n", "--force"]);
    assert!(forced, "{output}");
    assert!(
        output.contains("Loom has stopped"),
        "Loom was killed rather than shut down: {output}"
    );
    assert!(!loom.answers());
    assert!(loom.state_file().is_none(), "the state file is left behind");
}
