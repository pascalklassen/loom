mod support;

use std::path::Path;

use app::models::effort::stage;
use app::models::map::state as map_state;
use app::models::release::state as release_state;
use app::models::session::{kind, state};
use app::models::triage::state as triage_state;
use app::models::{Effort, Map, Project, Release, Session, Triage, User};
use laravel::model::create;
use laravel::testing::prelude::*;
use serde_json::Value;
use support::{git, repository};

fn served() -> Application {
    app::testing::create_with([("LOOM_SERVED", "true".to_owned())])
}

async fn user(name: &str) -> User {
    support::with_profile(
        create!(User::factory() { name: name, email: (format!("{}@example.com", name.to_lowercase())) })
            .await
            .unwrap(),
    )
    .await
}

async fn registered_by(app: &Application, user: &User, path: &Path) -> Project {
    app.post("/projects")
        .acting_as(user)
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

/// A repository on (fake) GitHub with one Issue waiting for Triage.
fn on_github(name: &str) -> std::path::PathBuf {
    let repository = repository(name);

    git(
        &repository,
        &["remote", "add", "origin", "https://github.com/acme/widgets.git"],
    );
    std::fs::write(
        repository.join(".git/fake-github.json"),
        json!({
            "issues": [{
                "number": 1,
                "title": "It breaks",
                "body": "",
                "labels": [],
                "comments": [],
                "state": "open",
            }],
            "labels": [],
        })
        .to_string(),
    )
    .unwrap();

    repository
}

/// Asks to remove the Project and returns the error Loom flashed, if any.
async fn removing(app: &Application, user: &User, project: &Project) -> Value {
    let response = app
        .delete(format!("/projects/{}", project.id))
        .acting_as(user)
        .header("Referer", format!("/projects/{}", project.id))
        .follow_redirects()
        .await;
    response.assert_ok();

    response
        .assert_inertia()
        .page()
        .flash
        .get("error")
        .cloned()
        .unwrap_or_default()
}

#[laravel::test(app = served)]
async fn every_user_sees_every_project_and_its_issues(app: Application) {
    let ada = user("Ada").await;
    let grace = user("Grace").await;
    // Each User reads a Project's Issues with their own token.
    app.put("/settings/github-token")
        .acting_as(&grace)
        .form([("github_token", "ghp_grace")])
        .await
        .assert_valid(&["github_token"]);
    let grace = User::find_or_fail(grace.id).await.unwrap();
    let project = registered_by(&app, &ada, &on_github("shared")).await;

    app.get("/projects")
        .acting_as(&grace)
        .await
        .assert_inertia()
        .component("Projects/Index")
        .equals("projects.0.id", project.id);
    app.get(format!("/projects/{}", project.id))
        .acting_as(&grace)
        .await
        .assert_inertia()
        .component("Projects/Show")
        .equals("project.id", project.id);

    let listing = app
        .get(format!("/projects/{}/issues", project.id))
        .acting_as(&grace)
        .await
        .json();
    assert_eq!(listing["needs_triage"][0]["number"], 1);
}

#[laravel::test(app = served)]
async fn every_user_can_change_a_projects_settings(app: Application) {
    let ada = user("Ada").await;
    let grace = user("Grace").await;
    let project = registered_by(&app, &ada, &repository("changed")).await;

    app.put(format!("/projects/{}/commit-setup", project.id))
        .acting_as(&grace)
        .json(json!({ "style": "conventional", "place": "machine" }))
        .await
        .assert_redirect();

    assert_eq!(
        Project::find_or_fail(project.id).await.unwrap().commit_style.as_deref(),
        Some("conventional")
    );
}

#[laravel::test(app = served)]
async fn removing_a_project_is_refused_while_another_user_has_open_work_in_it(app: Application) {
    let ada = user("Ada").await;
    let grace = user("Grace").await;

    for (what, project) in [
        ("chat", registered_by(&app, &ada, &repository("chat")).await),
        ("effort", registered_by(&app, &ada, &repository("effort")).await),
        ("map", registered_by(&app, &ada, &repository("map")).await),
        ("triage", registered_by(&app, &ada, &repository("triage")).await),
        ("release", registered_by(&app, &ada, &repository("release")).await),
    ] {
        open(what, &grace, &project).await;

        let refusal = removing(&app, &ada, &project).await;

        assert!(refusal.is_string(), "{what}: {refusal}");
        assert!(!refusal.as_str().unwrap().contains("Grace"), "{refusal}");
        assert!(Project::find(project.id).await.unwrap().is_some(), "{what}");
    }
}

#[laravel::test(app = served)]
async fn a_removed_users_open_work_doesnt_hold_a_project(app: Application) {
    let ada = user("Ada").await;
    let grace = user("Grace").await;
    let project = registered_by(&app, &ada, &repository("departed")).await;

    for what in ["chat", "effort", "map", "triage", "release"] {
        open(what, &grace, &project).await;
    }
    assert!(removing(&app, &ada, &project).await.is_string());

    app.delete(format!("/users/{}", grace.id))
        .acting_as(&ada)
        .await
        .assert_redirect();

    assert_eq!(removing(&app, &ada, &project).await, Value::Null);
    assert!(Project::find(project.id).await.unwrap().is_none());
    assert_eq!(
        Release::query()
            .filter(Release::project_id.eq(project.id))
            .count()
            .await
            .unwrap(),
        0
    );
}

/// Opens a piece of `user`'s work of this kind in the Project.
async fn open(what: &str, user: &User, project: &Project) {
    match what {
        "chat" => {
            create!(Session {
                user_id: user.id,
                project_id: project.id,
                kind: kind::CHAT,
                title: "Chat",
                cwd: (project.path.clone()),
                claude_session_id: (laravel::str::uuid().to_string()),
                mcp_token: (laravel::str::random(16)),
                state: state::IDLE,
                permission_mode: "default",
            })
            .await
            .unwrap();
        }
        "effort" => {
            create!(Effort {
                user_id: user.id,
                project_id: project.id,
                title: "Effort",
                idea: "",
                slug: "effort",
                branch: "loom/effort",
                worktree_path: "",
                stage: stage::GRILL,
            })
            .await
            .unwrap();
        }
        "map" => {
            create!(Map {
                user_id: user.id,
                project_id: project.id,
                title: "Map",
                idea: "",
                slug: "map",
                branch: "loom/map-map",
                worktree_path: "",
                state: map_state::WAYFINDING,
                fog: (json!([])),
                out_of_scope: (json!([])),
            })
            .await
            .unwrap();
        }
        "triage" => {
            create!(Triage {
                user_id: user.id,
                project_id: project.id,
                issue_number: 1_i64,
                title: "It breaks",
                branch: "loom/triage-1",
                worktree_path: "",
                forked_from: "",
                state: triage_state::RUNNING,
            })
            .await
            .unwrap();
        }
        "release" => {
            create!(Release {
                user_id: user.id,
                project_id: project.id,
                state: release_state::DRAFT,
                version: "0.2.0",
                bump: "minor",
                notes: "",
            })
            .await
            .unwrap();
        }
        _ => unreachable!(),
    }
}
