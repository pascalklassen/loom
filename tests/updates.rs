mod support;

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use app::models::gate_run::status as gate_status;
use app::models::release::state as release_state;
use app::models::session::state;
use app::models::{GateRun, Project, Release, Session, User};
use app::updates::{Update, Updates};
use laravel::model::{create, update};
use laravel::testing::prelude::*;
use serde_json::Value;
use support::session_in_state;

/// Offers an Update the way the desktop app does, and returns whether Loom has installed it.
async fn offer(app: &Application, version: &str) -> Arc<AtomicBool> {
    let installed = Arc::new(AtomicBool::new(false));
    let flag = Arc::clone(&installed);

    app.resolve::<Updates>()
        .await
        .offer(
            Update {
                version: version.to_owned(),
                notes: "### Features\n\n- Releases".to_owned(),
            },
            move || flag.store(true, Ordering::SeqCst),
        )
        .await;

    installed
}

async fn working_chat(app: &Application) -> Session {
    app.post("/chats")
        .json(json!({ "prompt": "hang forever" }))
        .await
        .assert_redirect();
    let chat = Session::query()
        .order_by(Session::id.desc())
        .first()
        .await
        .unwrap()
        .unwrap();

    session_in_state(chat.id, state::WORKING).await
}

#[laravel::test]
async fn every_page_shows_the_running_version_and_no_update_until_one_is_offered(app: Application) {
    app.get("/")
        .await
        .assert_inertia()
        .equals("loom.version", format!("{}-dev", env!("CARGO_PKG_VERSION")))
        .equals("loom.update", Value::Null);

    offer(&app, "9.9.9").await;

    app.get("/")
        .await
        .assert_inertia()
        .equals("loom.update.version", "9.9.9")
        .equals("loom.update.notes", "### Features\n\n- Releases")
        .equals("loom.update.waiting", false);
}

#[laravel::test]
async fn an_installed_loom_shows_its_version_as_it_is() {
    let app = app::testing::create_with([("LOOM_INSTALLED", "true".to_owned())]);

    app.get("/")
        .await
        .assert_inertia()
        .equals("loom.version", env!("CARGO_PKG_VERSION"));
}

#[laravel::test]
async fn an_update_installs_at_once_when_nothing_is_under_way(app: Application) {
    let installed = offer(&app, "9.9.9").await;

    app.post("/update/installation")
        .json(json!({ "now": false }))
        .await
        .assert_redirect();

    assert!(installed.load(Ordering::SeqCst));
}

#[laravel::test]
async fn an_update_waits_for_a_working_session_and_installs_once_it_is_done(app: Application) {
    let chat = working_chat(&app).await;
    let installed = offer(&app, "9.9.9").await;

    app.post("/update/installation")
        .json(json!({ "now": false }))
        .await
        .assert_redirect();
    app.tick("install-waiting-update").await.unwrap();

    assert!(!installed.load(Ordering::SeqCst));
    app.get("/")
        .await
        .assert_inertia()
        .equals("loom.update.waiting", true)
        .equals("loom.update.under_way.sessions", 1)
        .equals("loom.update.under_way.gates", 0)
        .equals("loom.update.under_way.releases", 0);

    app.post(format!("/sessions/{}/interrupt", chat.id))
        .await
        .assert_redirect();
    session_in_state(chat.id, state::IDLE).await;
    app.tick("install-waiting-update").await.unwrap();

    assert!(installed.load(Ordering::SeqCst));
}

#[laravel::test]
async fn an_update_waits_for_a_running_gate_and_a_release_under_way(app: Application) {
    let project = create!(Project {
        name: "widget",
        path: "C:/widget",
    })
    .await
    .unwrap();
    let mut release = create!(Release {
        user_id: (User::find_implicit().await.unwrap().id),
        project_id: project.id,
        state: release_state::GATING,
        version: "0.2.0",
        bump: "minor",
        notes: "",
    })
    .await
    .unwrap();
    let mut gate = create!(GateRun {
        release_id: Some(release.id),
        trigger: "release",
        name: "test",
        command: "cargo test",
        status: gate_status::RUNNING,
        output: "",
    })
    .await
    .unwrap();
    let installed = offer(&app, "9.9.9").await;

    app.post("/update/installation")
        .json(json!({ "now": false }))
        .await
        .assert_redirect();
    app.get("/")
        .await
        .assert_inertia()
        .equals("loom.update.under_way.gates", 1)
        .equals("loom.update.under_way.releases", 1);

    update!(gate {
        status: gate_status::PASSED
    })
    .await
    .unwrap();
    app.tick("install-waiting-update").await.unwrap();
    assert!(!installed.load(Ordering::SeqCst), "the Release is still Gating");

    update!(release {
        state: release_state::PUBLISHED
    })
    .await
    .unwrap();
    app.tick("install-waiting-update").await.unwrap();
    assert!(installed.load(Ordering::SeqCst));
}

#[laravel::test]
async fn install_now_does_not_wait_for_working_sessions(app: Application) {
    working_chat(&app).await;
    let installed = offer(&app, "9.9.9").await;

    app.post("/update/installation")
        .json(json!({ "now": true }))
        .await
        .assert_redirect();

    assert!(installed.load(Ordering::SeqCst));
}

#[laravel::test]
async fn a_waiting_update_can_be_put_off(app: Application) {
    working_chat(&app).await;
    let installed = offer(&app, "9.9.9").await;

    app.post("/update/installation")
        .json(json!({ "now": false }))
        .await
        .assert_redirect();
    app.delete("/update/installation").await.assert_redirect();

    app.get("/").await.assert_inertia().equals("loom.update.waiting", false);
    assert!(!installed.load(Ordering::SeqCst));
}

#[laravel::test]
async fn there_is_nothing_to_install_until_an_update_is_offered(app: Application) {
    app.post("/update/installation")
        .json(json!({ "now": true }))
        .await
        .assert_status(404);
}
