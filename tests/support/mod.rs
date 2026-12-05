#![allow(dead_code)]

use std::path::PathBuf;
use std::time::Duration;

use app::models::{Session, TranscriptEvent};
use laravel::testing::prelude::*;
use serde_json::Value;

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
    let output = std::process::Command::new("git")
        .args(arguments)
        .current_dir(cwd)
        .output()
        .unwrap();

    assert!(
        output.status.success(),
        "git {arguments:?} failed: {}",
        String::from_utf8_lossy(&output.stderr)
    );

    String::from_utf8_lossy(&output.stdout).trim().to_owned()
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
