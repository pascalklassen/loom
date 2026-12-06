mod support;

use std::path::Path;

use app::models::Project;
use app::models::project::defender_exclusion;
use laravel::testing::prelude::*;
use serde_json::Value;
use support::{eventually, repository};

/// A Loom on a PC where Defender scans files as they are written.
fn scanned() -> Application {
    app::testing::create_with([
        ("LOOM_DEFENDER", "true".to_owned()),
        ("LOOM_DEFENDER_BIN", "node".to_owned()),
        (
            "LOOM_DEFENDER_SCRIPT",
            concat!(env!("CARGO_MANIFEST_DIR"), "/tests/support/fake-defender.mjs").to_owned(),
        ),
    ])
}

async fn project(app: &Application, path: &Path) -> Project {
    app.post("/projects")
        .json(json!({ "path": path.display().to_string() }))
        .await
        .assert_redirect();

    Project::query()
        .order_by(Project::id.desc())
        .first()
        .await
        .unwrap()
        .expect("a Project")
}

/// What the pages offer to exclude, once Loom has heard from Defender.
async fn offered(app: &Application) -> Value {
    eventually("Defender to answer", async || {
        let offer = shown(app).await;
        (!offer.is_null()).then_some(offer)
    })
    .await
}

async fn shown(app: &Application) -> Value {
    app.get("/").await.assert_inertia().page().props["loom"]["defender"].clone()
}

/// Answers Loom's offer, and returns the error Loom flashed, if any.
async fn answer(app: &Application, exclude: bool) -> Value {
    let request = if exclude {
        app.post("/defender-exclusion")
    } else {
        app.delete("/defender-exclusion")
    };
    let response = request.header("Referer", "/").follow_redirects().await;
    response.assert_ok();

    response
        .assert_inertia()
        .page()
        .flash
        .get("error")
        .cloned()
        .unwrap_or_default()
}

#[laravel::test(app = scanned)]
async fn defender_scanning_is_offered_for_each_project_not_yet_asked_about(app: Application) {
    let project = project(&app, &repository("widgets")).await;

    assert_eq!(offered(&app).await, json!({ "projects": [project.name] }));
}

#[laravel::test]
async fn nothing_is_offered_where_defender_does_not_scan(app: Application) {
    project(&app, &repository("widgets")).await;

    assert_eq!(shown(&app).await, Value::Null);
}

#[laravel::test(app = scanned)]
async fn excluding_leaves_the_worktrees_and_loom_s_home_unscanned_and_asks_no_more(app: Application) {
    let path = repository("widgets");
    let project = project(&app, &path).await;
    offered(&app).await;

    assert_eq!(answer(&app, true).await, Value::Null);

    let excluded = std::fs::read_to_string(path.join("fake-defender.log")).unwrap();
    let worktrees = std::path::absolute(path.join(".loom").join("worktrees")).unwrap();
    assert!(excluded.lines().any(|line| Path::new(line) == worktrees), "{excluded}");
    assert!(excluded.lines().any(|line| line.ends_with("home")), "{excluded}");
    assert_eq!(
        Project::find_or_fail(project.id)
            .await
            .unwrap()
            .defender_exclusion
            .as_deref(),
        Some(defender_exclusion::EXCLUDED)
    );
    assert_eq!(shown(&app).await, Value::Null);
}

#[laravel::test(app = scanned)]
async fn declining_leaves_defender_alone_and_asks_no_more(app: Application) {
    let path = repository("widgets");
    let project = project(&app, &path).await;
    offered(&app).await;

    assert_eq!(answer(&app, false).await, Value::Null);

    assert!(!path.join("fake-defender.log").exists());
    assert_eq!(
        Project::find_or_fail(project.id)
            .await
            .unwrap()
            .defender_exclusion
            .as_deref(),
        Some(defender_exclusion::DECLINED)
    );
    assert_eq!(shown(&app).await, Value::Null);
}

#[laravel::test(app = scanned)]
async fn a_folder_defender_keeps_scanning_is_said_and_asked_about_again(app: Application) {
    let path = repository("widgets");
    std::fs::write(path.join("fake-defender-refuses"), "").unwrap();
    let project = project(&app, &path).await;
    offered(&app).await;

    let error = answer(&app, true).await;
    assert!(error.as_str().unwrap().contains("policy"), "{error}");

    assert_eq!(
        Project::find_or_fail(project.id).await.unwrap().defender_exclusion,
        None
    );
    offered(&app).await;
}
