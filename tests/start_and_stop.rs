use std::path::{Path, PathBuf};
use std::process::{Child, Command, Output, Stdio};
use std::sync::OnceLock;

use app::models::session::state;
use app::models::{Session, User};
use app::running::Running;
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
    app::testing::create_with([
        ("LOOM_HOME", home.display().to_string()),
        ("SERVER_PORT", "7999".to_owned()),
    ])
}

fn state_file(home: &Path) -> Option<Value> {
    let contents = std::fs::read_to_string(Running::path(home)).ok()?;
    Some(serde_json::from_str(&contents).unwrap())
}

/// A process that outlives the test's checks, to stand in for another Loom.
struct Alive(Child);

impl Alive {
    fn new() -> Self {
        let child = Command::new("node")
            .args(["-e", "setTimeout(() => {}, 60000)"])
            .stdout(Stdio::null())
            .spawn()
            .unwrap();
        Self(child)
    }
}

impl Drop for Alive {
    fn drop(&mut self) {
        let _ = self.0.kill();
    }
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
async fn a_booting_loom_leaves_the_state_file_of_another_running_loom_alone() {
    let home = home("leaves");
    let other = Alive::new();
    let recorded = json!({ "pid": other.0.id(), "port": 7400, "token": "the other Loom's" });
    std::fs::write(Running::path(&home), recorded.to_string()).unwrap();

    app_in(&home).tick("record-running-loom").await.unwrap();

    assert_eq!(state_file(&home).unwrap(), recorded);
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
    let app = app_in(&home("refuses"));

    app.post("/api/shutdown").await.assert_status(403);
    app.post("/api/shutdown")
        .token("not-the-token")
        .await
        .assert_status(403);
}

/// The test runner shares its console with cargo and the terminal, as a Loom run in the
/// foreground does, and Ctrl+C on that console would reach them all.
#[cfg(windows)]
#[laravel::test]
async fn a_loom_sharing_its_console_refuses_to_shut_itself_down(app: Application) {
    let running = app.resolve::<Running>().await;

    app.post("/api/shutdown").token(&running.token).await.assert_status(409);
}

/// The built `loom` binary, run as a user would from the checkout, with a home, port and database
/// of its own.
struct LoomBinary {
    home: PathBuf,
    port: u16,
    database: String,
}

impl LoomBinary {
    fn new(name: &str, database: &str) -> Self {
        let free = std::net::TcpListener::bind("127.0.0.1:0").unwrap();

        Self {
            home: home(name),
            port: free.local_addr().unwrap().port(),
            database: database.to_owned(),
        }
    }

    fn run(&self, arguments: &[&str]) -> (bool, String) {
        let Output { status, stdout, stderr } = Command::new(env!("CARGO_BIN_EXE_loom"))
            .args(arguments)
            .current_dir(env!("CARGO_MANIFEST_DIR"))
            .envs(app::testing::ENV)
            .env("LOOM_HOME", &self.home)
            .env("SERVER_PORT", self.port.to_string())
            .env("DATABASE_URL", &self.database)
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

    fn log(&self) -> PathBuf {
        self.home.join("loom.log")
    }
}

impl Drop for LoomBinary {
    fn drop(&mut self) {
        if self.answers() {
            self.run(&["stop", "-n", "--force"]);
        }
    }
}

static E2E_DATABASE: OnceLock<String> = OnceLock::new();

fn app_on_e2e_database() -> Application {
    let database = E2E_DATABASE.get_or_init(app::testing::database);

    app::testing::configure().with_env("DATABASE_URL", database).create()
}

#[laravel::test(app = app_on_e2e_database)]
async fn loom_starts_in_the_background_and_shuts_down_when_asked(_app: Application) {
    let loom = LoomBinary::new("e2e", E2E_DATABASE.get().unwrap());

    let (stopped, output) = loom.run(&["stop", "-n"]);
    assert!(stopped, "{output}");
    assert!(output.contains("Loom isn't running"), "{output}");

    let (started, output) = loom.run(&["start", "-n"]);
    assert!(started, "{output}");
    assert!(output.contains(&format!("http://127.0.0.1:{}", loom.port)), "{output}");
    assert!(loom.answers());
    assert!(state_file(&loom.home).is_some());

    let (started_again, output) = loom.run(&["start", "-n"]);
    assert!(started_again, "{output}");
    assert!(output.contains("already running"), "{output}");

    create!(Session {
        user_id: (User::find_implicit().await.unwrap().id),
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
        output.contains("Loom has shut down"),
        "Loom was killed rather than shut down: {output}"
    );
    assert!(!loom.answers());
    assert!(state_file(&loom.home).is_none(), "the state file is left behind");
}

#[laravel::test]
async fn a_loom_that_cannot_start_shows_what_it_wrote_this_time() {
    let loom = LoomBinary::new("fails", &app::testing::database());
    std::fs::write(loom.log(), "a line from an earlier run\n").unwrap();
    let _taken = std::net::TcpListener::bind(("127.0.0.1", loom.port)).unwrap();

    let (started, output) = loom.run(&["start", "-n"]);

    assert!(!started, "{output}");
    assert!(output.contains("Loom didn't start"), "{output}");
    assert!(!output.contains("a line from an earlier run"), "{output}");
}
