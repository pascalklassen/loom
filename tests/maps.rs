mod support;

use std::path::Path;

use app::models::decision::{kind as decision_kind, state as decision_state};
use app::models::map::state as map_state;
use app::models::session::{kind, state};
use app::models::{Decision, Draft, Map, Project, Session};
use laravel::testing::prelude::*;
use serde_json::Value;
use support::{call_tool, eventually, git, latest_session, plain_folder, repository, session_in_state, transcript};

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

async fn pending_draft(map_id: i64) -> Draft {
    Draft::first_where(Draft::map_id.eq(map_id) & Draft::kind.eq("map") & Draft::status.eq("pending"))
        .await
        .unwrap()
        .expect("a pending Draft")
}

async fn last_message_to(session_id: i64) -> String {
    transcript(session_id)
        .await
        .iter()
        .rev()
        .find(|event| event.kind == "user")
        .map(|event| event.data["text"].as_str().unwrap().to_owned())
        .unwrap_or_default()
}

/// A charted Map: three Decisions, the last one blocked by the first.
fn charted(destination: &str) -> Value {
    json!({
        "destination": destination,
        "notes": "Plugins run in a sandbox.",
        "fog": ["How plugins are distributed"],
        "out_of_scope": ["A plugin marketplace"],
        "decisions": [
            {
                "title": "Which sandbox",
                "question": "Which sandbox runs a plugin?",
                "kind": "research",
                "hitl": false,
                "blocked_by": [],
            },
            {
                "title": "Plugin API shape",
                "question": "What does a plugin see of Loom?",
                "kind": "grilling",
                "hitl": true,
                "blocked_by": [],
            },
            {
                "title": "Sandbox spike",
                "question": "Does the sandbox start fast enough?",
                "kind": "prototype",
                "hitl": true,
                "blocked_by": [1],
            },
        ],
    })
}

async fn decide(app: &Application, draft: &Draft, decision: Value) {
    app.put(format!("/drafts/{}", draft.id))
        .json(decision)
        .await
        .assert_redirect();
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

#[laravel::test]
async fn a_map_is_charted_sent_back_and_approved(app: Application) {
    let map = start_map(&app, "map-chart", &[]).await;
    let chart = chart_session(map.id).await;
    session_in_state(chart.id, state::IDLE).await;

    let submitted = call_tool(&app, &chart, "submit_map", charted("Loom loads plugins.")).await;
    assert_eq!(submitted["isError"], false, "{submitted}");
    let first = pending_draft(map.id).await;

    app.get(format!("/maps/{}", map.id))
        .await
        .assert_inertia()
        .equals("drafts.0.id", first.id)
        .equals("drafts.0.kind", "map")
        .equals("drafts.0.status", "pending")
        .equals("drafts.0.payload.destination", "Loom loads plugins.")
        .equals("drafts.0.payload.decisions.2.title", "Sandbox spike");

    app.put(format!("/drafts/{}", first.id))
        .json(json!({ "decision": "request_changes" }))
        .await
        .assert_invalid(&["feedback"]);
    decide(
        &app,
        &first,
        json!({ "decision": "request_changes", "feedback": "Name the sandbox first." }),
    )
    .await;

    assert!(last_message_to(chart.id).await.contains("Name the sandbox first."));
    assert_eq!(Map::find_or_fail(map.id).await.unwrap().state, map_state::CHARTING);
    assert_eq!(
        Decision::query().count().await.unwrap(),
        0,
        "a Map sent back charts nothing"
    );
    session_in_state(chart.id, state::IDLE).await;

    call_tool(&app, &chart, "submit_map", charted("Loom loads sandboxed plugins.")).await;
    let second = pending_draft(map.id).await;
    assert_ne!(second.id, first.id);
    let first = Draft::find_or_fail(first.id).await.unwrap();
    assert_eq!(first.status, "superseded");
    assert_eq!(first.feedback.as_deref(), Some("Name the sandbox first."));

    decide(&app, &second, json!({ "decision": "approve" })).await;

    let map = Map::find_or_fail(map.id).await.unwrap();
    assert_eq!(map.state, map_state::WAYFINDING);
    assert_eq!(map.destination.as_deref(), Some("Loom loads sandboxed plugins."));
    assert_eq!(map.notes.as_deref(), Some("Plugins run in a sandbox."));
    assert_eq!(map.fog, json!(["How plugins are distributed"]));
    assert_eq!(map.out_of_scope, json!(["A plugin marketplace"]));

    let decisions = Decision::query()
        .filter(Decision::map_id.eq(map.id))
        .order_by(Decision::position.asc())
        .get()
        .await
        .unwrap();
    let rows: Vec<_> = decisions
        .iter()
        .map(|decision| {
            (
                decision.position,
                decision.title.as_str(),
                decision.kind.as_str(),
                decision.hitl,
                decision.blockers(),
                decision.state.as_str(),
            )
        })
        .collect();
    assert_eq!(
        rows,
        vec![
            (
                1,
                "Which sandbox",
                decision_kind::RESEARCH,
                false,
                vec![],
                decision_state::OPEN
            ),
            (
                2,
                "Plugin API shape",
                decision_kind::GRILLING,
                true,
                vec![],
                decision_state::OPEN
            ),
            (
                3,
                "Sandbox spike",
                decision_kind::PROTOTYPE,
                true,
                vec![1],
                decision_state::OPEN
            ),
        ]
    );
    assert_eq!(decisions[1].question, "What does a plugin see of Loom?");

    app.get(format!("/maps/{}", map.id))
        .await
        .assert_inertia()
        .equals("map.state", map_state::WAYFINDING)
        .equals("map.destination", "Loom loads sandboxed plugins.")
        .equals("map.notes", "Plugins run in a sandbox.")
        .equals("map.fog", json!(["How plugins are distributed"]))
        .equals("map.out_of_scope", json!(["A plugin marketplace"]))
        .equals("drafts.0.status", "approved")
        .equals("decisions.so_far", json!([]))
        .equals("decisions.frontier.0.title", "Which sandbox")
        .equals("decisions.frontier.1.title", "Plugin API shape")
        .equals("decisions.frontier.1.hitl", true)
        .equals("decisions.blocked.0.title", "Sandbox spike")
        .equals("decisions.blocked.0.waits_on", json!(["Which sandbox"]));

    let late = call_tool(&app, &chart, "submit_map", charted("Somewhere else.")).await;
    assert_eq!(late["isError"], true, "a Map is charted only once it is approved");
    assert_eq!(
        Draft::query().filter(Draft::map_id.eq(map.id)).count().await.unwrap(),
        2
    );
}

#[laravel::test]
async fn submit_map_refuses_blockers_that_point_forward_or_out_of_range(app: Application) {
    let map = start_map(&app, "map-forward", &[]).await;
    let chart = chart_session(map.id).await;
    session_in_state(chart.id, state::IDLE).await;

    for blocked_by in [json!([2]), json!([1]), json!([0]), json!([7])] {
        let mut map_with_blockers = charted("Loom loads plugins.");
        map_with_blockers["decisions"][0]["blocked_by"] = blocked_by.clone();

        let refused = call_tool(&app, &chart, "submit_map", map_with_blockers).await;

        assert_eq!(refused["isError"], true, "blocked by {blocked_by}");
        assert!(
            refused["content"][0]["text"]
                .as_str()
                .unwrap()
                .contains("earlier in the list"),
            "{refused}"
        );
    }

    let mut unkinded = charted("Loom loads plugins.");
    unkinded["decisions"][1]["kind"] = json!("spike");
    assert_eq!(call_tool(&app, &chart, "submit_map", unkinded).await["isError"], true);

    let mut twice = charted("Loom loads plugins.");
    twice["decisions"][1]["title"] = json!("Which sandbox");
    assert_eq!(call_tool(&app, &chart, "submit_map", twice).await["isError"], true);

    assert_eq!(Draft::query().count().await.unwrap(), 0);
}

#[laravel::test]
async fn submit_map_is_refused_from_other_sessions(app: Application) {
    let map = start_map(&app, "map-other", &[]).await;

    app.post("/chats")
        .json(json!({ "prompt": "hello" }))
        .await
        .assert_redirect();
    let chat = latest_session().await;
    assert_eq!(chat.kind, kind::CHAT);

    let refused = call_tool(&app, &chat, "submit_map", charted("Loom loads plugins.")).await;

    assert_eq!(refused["isError"], true);
    assert_eq!(Draft::query().count().await.unwrap(), 0);
    assert_eq!(Map::find_or_fail(map.id).await.unwrap().state, map_state::CHARTING);
}

#[laravel::test]
async fn ending_a_map_drops_its_pending_draft(app: Application) {
    let map = start_map(&app, "map-end-draft", &[]).await;
    let chart = chart_session(map.id).await;
    session_in_state(chart.id, state::IDLE).await;
    call_tool(&app, &chart, "submit_map", charted("Loom loads plugins.")).await;
    let draft = pending_draft(map.id).await;

    app.delete(format!("/maps/{}", map.id)).await.assert_redirect();
    settled(map.id).await;

    assert_eq!(Draft::find_or_fail(draft.id).await.unwrap().status, "superseded");

    decide(&app, &draft, json!({ "decision": "approve" })).await;
    assert_eq!(Decision::query().count().await.unwrap(), 0);
}
