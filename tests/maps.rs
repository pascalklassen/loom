mod support;

use std::path::Path;

use app::models::map::state as map_state;
use app::models::session::{kind, state};
use app::models::{Map, Project, Session};
use laravel::testing::prelude::*;
use support::{eventually, git, plain_folder, repository, session_in_state, transcript};

async fn register(app: &Application, path: &Path) -> Project {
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

/// Registers a repository with the given `.loom` files as a Project and starts a Map in it.
async fn start_map(app: &Application, name: &str, loom_files: &[(&str, &str)]) -> Map {
    let repository = repository(name);

    for (file, contents) in loom_files {
        let path = repository.join(".loom").join(file);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, contents).unwrap();
    }

    let project = register(app, &repository).await;

    post_map(app, &project).await
}

async fn post_map(app: &Application, project: &Project) -> Map {
    app.post(format!("/projects/{}/maps", project.id))
        .json(json!({ "title": "Plugin system", "idea": "Let users extend Loom." }))
        .await
        .assert_redirect();

    Map::query()
        .order_by(Map::id.desc())
        .first()
        .await
        .unwrap()
        .expect("a Map")
}

async fn chart_session(map_id: i64) -> Session {
    eventually("the Charting Session", async || {
        Session::first_where(Session::map_id.eq(map_id) & Session::kind.eq(kind::CHART))
            .await
            .unwrap()
    })
    .await
}

async fn settled(map_id: i64) -> Map {
    eventually("Loom to finish its step", async || {
        Map::find(map_id).await.unwrap().filter(|map| map.busy.is_none())
    })
    .await
}

#[laravel::test]
async fn starting_a_map_forks_its_branch_and_worktree_and_opens_the_charting_session(app: Application) {
    let map = start_map(&app, "map-start", &[]).await;
    let project = Project::find_or_fail(map.project_id).await.unwrap();

    assert_eq!(map.state, map_state::CHARTING);
    assert!(map.branch.starts_with("loom/map-plugin-system-"), "{}", map.branch);
    assert!(Path::new(&map.worktree_path).join("README.md").exists());
    assert_eq!(
        git(Path::new(&project.path), &["rev-parse", &map.branch]),
        git(Path::new(&project.path), &["rev-parse", "main"]),
        "the Map's branch forks from the Base branch"
    );

    let chart = chart_session(map.id).await;
    session_in_state(chart.id, state::IDLE).await;

    assert_eq!(chart.cwd, map.worktree_path);
    assert_eq!(chart.permission_mode, "default");
    assert_eq!(
        transcript(chart.id).await[0].data["text"],
        "/loom:wayfinder chart Plugin system\n\nLet users extend Loom."
    );

    app.get(format!("/projects/{}", project.id))
        .await
        .assert_inertia()
        .equals("maps.0.title", "Plugin system")
        .equals("maps.0.state", map_state::CHARTING);
    app.get(format!("/maps/{}", map.id))
        .await
        .assert_inertia()
        .component("Maps/Show")
        .equals("map.state", map_state::CHARTING)
        .equals("map.branch", &map.branch)
        .equals("sessions.0.id", chart.id)
        .equals("sessions.0.kind", kind::CHART)
        .equals("sessions.0.details.branch", &map.branch);
    app.get(format!("/sessions/{}", chart.id))
        .await
        .assert_inertia()
        .equals("map.id", map.id);
}

#[laravel::test]
async fn a_map_needs_a_title_and_an_idea(app: Application) {
    let project = register(&app, &repository("map-invalid")).await;

    app.post(format!("/projects/{}/maps", project.id))
        .json(json!({ "title": "Plugin system" }))
        .await
        .assert_invalid(&["idea"]);

    assert_eq!(Map::query().count().await.unwrap(), 0);
}

#[laravel::test]
async fn the_charting_session_runs_as_the_projects_stages_chart_says(app: Application) {
    let map = start_map(
        &app,
        "map-config",
        &[(
            "config.yaml",
            "stages:\n  chart:\n    skill: house:wayfinder\n    permission_mode: plan\n    model: sonnet\n",
        )],
    )
    .await;

    let chart = chart_session(map.id).await;

    assert_eq!(chart.permission_mode, "plan");
    assert_eq!(chart.model.as_deref(), Some("sonnet"));
    assert_eq!(
        transcript(chart.id).await[0].data["text"],
        "/house:wayfinder chart Plugin system\n\nLet users extend Loom."
    );
}

#[laravel::test]
async fn a_folder_projects_map_forks_from_a_fresh_snapshot_in_looms_own_repository(app: Application) {
    let folder = plain_folder("map-folder");
    let project = register(&app, &folder).await;
    eventually("the first Snapshot", async || {
        Project::find_or_fail(project.id)
            .await
            .unwrap()
            .snapshot_state
            .filter(|state| state == "done")
    })
    .await;
    std::fs::write(folder.join("src/main.c"), "int main(void);\n").unwrap();

    let map = post_map(&app, &project).await;
    let worktree = Path::new(&map.worktree_path);

    assert_eq!(map.state, map_state::CHARTING);
    assert!(!worktree.starts_with(&folder), "{}", map.worktree_path);
    assert_eq!(
        std::fs::read_to_string(worktree.join("src/main.c")).unwrap(),
        "int main(void);\n",
        "the Map started from the folder as it is now"
    );
    assert!(!folder.join(".git").exists());

    let git_dir = project.git_dir.clone().unwrap();
    assert_eq!(
        git(
            Path::new(&git_dir),
            &["--git-dir", &git_dir, "branch", "--list", &map.branch]
        )
        .trim_start_matches(['*', '+', ' ']),
        map.branch,
        "the Map's branch lives in Loom's repository for the folder"
    );

    let chart = chart_session(map.id).await;
    assert_eq!(chart.cwd, map.worktree_path);
}

#[laravel::test]
async fn ending_a_map_ends_its_sessions_and_removes_its_worktree_and_branch(app: Application) {
    let map = start_map(&app, "map-end", &[]).await;
    let chart = chart_session(map.id).await;
    session_in_state(chart.id, state::IDLE).await;

    app.delete(format!("/maps/{}", map.id)).await.assert_redirect();
    let ended = settled(map.id).await;

    assert!(ended.ended_at.is_some());
    assert_eq!(ended.error, None);
    assert!(!Path::new(&map.worktree_path).exists());

    let project = Project::find_or_fail(map.project_id).await.unwrap();
    assert_eq!(
        git(Path::new(&project.path), &["branch", "--list", "loom/*"]),
        "",
        "the Map's branch is left behind"
    );
    assert_eq!(Session::find_or_fail(chart.id).await.unwrap().state, state::ENDED);

    app.get(format!("/maps/{}", map.id))
        .await
        .assert_inertia()
        .component("Maps/Show")
        .satisfies::<String>("map.ended_at", |ended_at| !ended_at.is_empty());
    app.get(format!("/projects/{}", project.id))
        .await
        .assert_inertia()
        .equals("maps.0.ended", true);

    app.delete(format!("/maps/{}", map.id)).await.assert_redirect();
    assert_eq!(Map::find_or_fail(map.id).await.unwrap().ended_at, ended.ended_at);
}
