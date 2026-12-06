#![allow(dead_code)]

use std::path::PathBuf;
use std::time::Duration;

use app::models::{Profile, Session, TranscriptEvent, User};
use laravel::model::create;
use laravel::testing::prelude::*;
use serde_json::Value;

/// Gives the User a Current Profile, without which a served User starts no Session.
pub async fn with_profile(user: User) -> User {
    create!(Profile {
        user_id: user.id,
        name: "personal",
        config_dir: (format!("C:/profiles/{}", user.email)),
        current: true,
    })
    .await
    .unwrap();

    user
}

/// Waits until `ready` holds, since Claude Code and Loom's own steps run beside the test.
pub async fn eventually<T, F>(what: &str, mut ready: F) -> T
where
    F: AsyncFnMut() -> Option<T>,
{
    for _ in 0..400 {
        if let Some(value) = ready().await {
            return value;
        }

        tokio::time::sleep(Duration::from_millis(25)).await;
    }

    panic!("timed out waiting for {what}");
}

pub async fn session_in_state(session_id: i64, state: &str) -> Session {
    eventually(&format!("Session {session_id} to be {state}"), async || {
        Session::find(session_id)
            .await
            .unwrap()
            .filter(|session| session.state == state)
    })
    .await
}

pub async fn transcript(session_id: i64) -> Vec<TranscriptEvent> {
    TranscriptEvent::query()
        .filter(TranscriptEvent::session_id.eq(session_id))
        .order_by(TranscriptEvent::seq.asc())
        .get()
        .await
        .unwrap()
}

pub async fn kinds(session_id: i64) -> Vec<String> {
    transcript(session_id)
        .await
        .into_iter()
        .map(|event| event.kind)
        .collect()
}

pub async fn latest_session() -> Session {
    Session::query()
        .order_by(Session::id.desc())
        .first()
        .await
        .unwrap()
        .expect("a Session")
}

/// Calls one of Loom's handoff tools the way Claude Code would, and returns the tool's result.
pub async fn call_tool(app: &Application, session: &Session, tool: &str, arguments: Value) -> Value {
    let response = app
        .post(format!("/api/mcp/{}", session.mcp_token))
        .json(json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "tools/call",
            "params": { "name": tool, "arguments": arguments },
        }))
        .await;

    response.assert_ok();

    response.json()["result"].clone()
}

/// A fresh git repository with one commit on `main`, for tests that need a Project.
pub fn repository(name: &str) -> PathBuf {
    let path = std::env::temp_dir().join(format!("loom-test-{name}-{}", laravel::str::random(8)));
    std::fs::create_dir_all(&path).unwrap();

    git(&path, &["init", "-q", "-b", "main"]);
    git(&path, &["config", "user.email", "loom@example.test"]);
    git(&path, &["config", "user.name", "Loom Tests"]);
    git(&path, &["config", "commit.gpgsign", "false"]);
    git(&path, &["config", "core.autocrlf", "false"]);
    std::fs::write(path.join("README.md"), "# Test\n").unwrap();
    git(&path, &["add", "-A"]);
    git(&path, &["commit", "-q", "-m", "first"]);

    path
}

pub fn git(cwd: &std::path::Path, arguments: &[&str]) -> String {
    try_git(cwd, arguments).unwrap_or_else(|error| panic!("git {arguments:?} failed: {error}"))
}

/// Runs git, giving back what it wrote to stderr when it fails. For polling a branch Loom may be
/// committing to: on Windows, reading a ref while git replaces it can fail as if it were missing.
pub fn try_git(cwd: &std::path::Path, arguments: &[&str]) -> Result<String, String> {
    let output = std::process::Command::new("git")
        .args(arguments)
        .current_dir(cwd)
        .output()
        .unwrap();

    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).into_owned());
    }

    Ok(String::from_utf8_lossy(&output.stdout).trim().to_owned())
}

/// A git repository whose `main` tracks a bare `origin`, standing in for a remote.
pub fn repository_with_remote(name: &str) -> (PathBuf, PathBuf) {
    let work = repository(name);
    let remote = work.with_file_name(format!("{}-origin.git", work.file_name().unwrap().to_string_lossy()));

    git(
        work.parent().unwrap(),
        &["init", "-q", "--bare", "-b", "main", &remote.display().to_string()],
    );
    git(&work, &["remote", "add", "origin", &remote.display().to_string()]);
    git(&work, &["push", "-q", "-u", "origin", "main"]);

    (work, remote)
}

/// Someone else pushed to the remote's `main` since the working copy last fetched it.
pub fn push_from_elsewhere(remote: &std::path::Path, file: &str, contents: &str) {
    let other = std::env::temp_dir().join(format!("loom-test-elsewhere-{}", laravel::str::random(8)));
    git(
        remote.parent().unwrap(),
        &[
            "clone",
            "-q",
            &remote.display().to_string(),
            &other.display().to_string(),
        ],
    );
    git(&other, &["config", "user.email", "other@example.test"]);
    git(&other, &["config", "user.name", "Someone Else"]);
    git(&other, &["config", "commit.gpgsign", "false"]);
    std::fs::write(other.join(file), contents).unwrap();
    git(&other, &["add", "-A"]);
    git(&other, &["commit", "-q", "-m", "Elsewhere"]);
    git(&other, &["push", "-q", "origin", "main"]);
}

/// A plain folder that is no git repository, such as an SVN working copy, for tests that need a
/// Folder Project. It holds a fake `.svn` folder and a `src` folder with one file.
pub fn plain_folder(name: &str) -> PathBuf {
    let path = std::env::temp_dir().join(format!("loom-test-{name}-{}", laravel::str::random(8)));

    for (file, contents) in [(".svn/wc.db", "svn"), ("src/main.c", "int main;\n")] {
        let file = path.join(file);
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(file, contents).unwrap();
    }

    path
}

/// Puts the database back as it was before work belonged to a User.
pub async fn database_from_before_ownership() {
    let db = laravel::db::default_connection().unwrap();

    for sql in [
        "drop index profiles_user_id_name_unique",
        "create unique index profiles_name_unique on profiles (name)",
        "delete from migrations where migration like '%profile_names_per_user'",
    ] {
        db.query(sql).statement().await.unwrap();
    }

    for table in [
        "profiles",
        "loom_sessions",
        "efforts",
        "maps",
        "triages",
        "retros",
        "releases",
    ] {
        db.schema()
            .alter(table, |blueprint| {
                blueprint.drop_index(format!("{table}_user_id_index"));
                blueprint.drop_column("user_id");
            })
            .await
            .unwrap();
    }

    db.query("delete from migrations where migration like '%add_user_id_to_work'")
        .statement()
        .await
        .unwrap();
}
