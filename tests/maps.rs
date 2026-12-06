mod support;

use std::path::Path;

use app::models::decision::{kind as decision_kind, state as decision_state};
use app::models::map::state as map_state;
use app::models::session::{kind, state};
use app::models::{Decision, Draft, Effort, Map, Project, Session, User};
use laravel::model::{create, update};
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
async fn ending_a_map_whose_documents_went_out_for_a_pull_request_deletes_its_remote_branch(app: Application) {
    let map = start_map(&app, "map-end-remote", &[]).await;
    let chart = chart_session(map.id).await;
    session_in_state(chart.id, state::IDLE).await;
    let project = Project::find_or_fail(map.project_id).await.unwrap();
    let checkout = Path::new(&project.path);
    let origin = checkout.with_extension("origin.git");
    git(
        checkout,
        &["init", "-q", "--bare", "-b", "main", &origin.display().to_string()],
    );
    // A GitHub origin, so the Map's documents merge through a pull request, whose pushes land beside it.
    let github = "https://github.com/acme/widgets.git";
    git(checkout, &["remote", "add", "origin", github]);
    git(
        checkout,
        &["config", &format!("url.{}.pushInsteadOf", origin.display()), github],
    );
    // As a hand-over whose merge then failed leaves it.
    git(checkout, &["push", "-q", "origin", "main", &map.branch]);

    app.delete(format!("/maps/{}", map.id)).await.assert_redirect();
    let ended = settled(map.id).await;

    assert_eq!(ended.error, None);
    assert_eq!(
        git(&origin, &["branch", "--list", &map.branch]),
        "",
        "the Map's branch is left on the remote"
    );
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
                decision_state::RUNNING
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

/// A Map charted with these Decisions and approved, so it is finding its way.
async fn wayfinding(app: &Application, name: &str, decisions: Value) -> Map {
    wayfinding_with(app, name, &[], decisions).await
}

async fn wayfinding_with(app: &Application, name: &str, loom_files: &[(&str, &str)], decisions: Value) -> Map {
    let map = start_map(app, name, loom_files).await;
    let chart = chart_session(map.id).await;
    session_in_state(chart.id, state::IDLE).await;

    let mut chart_with = charted("Loom loads plugins.");
    chart_with["decisions"] = decisions;
    let submitted = call_tool(app, &chart, "submit_map", chart_with).await;
    assert_eq!(submitted["isError"], false, "{submitted}");
    decide(app, &pending_draft(map.id).await, json!({ "decision": "approve" })).await;

    Map::find_or_fail(map.id).await.unwrap()
}

fn grilling(title: &str, blocked_by: &[i64]) -> Value {
    json!({
        "title": title,
        "question": format!("{title}?"),
        "kind": "grilling",
        "hitl": true,
        "blocked_by": blocked_by,
    })
}

fn research(title: &str, blocked_by: &[i64]) -> Value {
    json!({
        "title": title,
        "question": format!("{title}?"),
        "kind": "research",
        "hitl": false,
        "blocked_by": blocked_by,
    })
}

async fn decision_titled(map_id: i64, title: &str) -> Decision {
    Decision::first_where(Decision::map_id.eq(map_id) & Decision::title.eq(title))
        .await
        .unwrap()
        .expect("the Decision")
}

/// Starts the Decision as the user does on the Map page, and waits for its Session to be idle.
async fn start_decision(app: &Application, map_id: i64, title: &str) -> (Decision, Session) {
    let decision = decision_titled(map_id, title).await;

    app.post(format!("/decisions/{}/start", decision.id))
        .await
        .assert_redirect();

    let decision = decision_titled(map_id, title).await;
    let session_id = decision.session_id.expect("the Decision's Session");
    let session = session_in_state(session_id, state::IDLE).await;

    (decision, session)
}

async fn resolve(app: &Application, session: &Session, gist: &str) -> Value {
    call_tool(
        app,
        session,
        "resolve_decision",
        json!({ "answer": format!("We decided: {gist}."), "gist": gist }),
    )
    .await
}

async fn resolved(map_id: i64, title: &str) -> Decision {
    eventually("the Decision to be resolved", async || {
        Some(decision_titled(map_id, title).await).filter(|decision| decision.state == decision_state::RESOLVED)
    })
    .await
}

fn commit_file(worktree: &str, file: &str, contents: &str) {
    let path = Path::new(worktree).join(file);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, contents).unwrap();
    git(Path::new(worktree), &["add", "-A"]);
    git(Path::new(worktree), &["commit", "-q", "-m", &format!("add {file}")]);
}

#[laravel::test]
async fn starting_a_hitl_decision_opens_its_session_in_a_worktree_cut_from_the_maps_branch(app: Application) {
    let map = start_map(&app, "decision-start", &[]).await;
    let chart = chart_session(map.id).await;
    session_in_state(chart.id, state::IDLE).await;
    call_tool(&app, &chart, "submit_map", charted("Loom loads plugins.")).await;
    decide(&app, &pending_draft(map.id).await, json!({ "decision": "approve" })).await;
    let project = Project::find_or_fail(map.project_id).await.unwrap();

    let (decision, session) = start_decision(&app, map.id, "Plugin API shape").await;

    assert_eq!(decision.state, decision_state::RUNNING);
    let branch = decision.branch.clone().unwrap();
    let worktree = decision.worktree_path.clone().unwrap();
    assert_ne!(branch, map.branch);
    assert_ne!(worktree, map.worktree_path);
    assert_eq!(
        git(Path::new(&project.path), &["rev-parse", &branch]),
        git(Path::new(&project.path), &["rev-parse", &map.branch]),
        "the Decision's branch forks from the Map's branch"
    );
    assert!(Path::new(&worktree).join("README.md").exists());

    assert_eq!(session.kind, kind::DECISION);
    assert_eq!(session.map_id, Some(map.id));
    assert_eq!(session.decision_id, Some(decision.id));
    assert_eq!(session.cwd, worktree);
    assert_eq!(session.permission_mode, "default");

    let prompt = transcript(session.id).await[0].data["text"]
        .as_str()
        .unwrap()
        .to_owned();
    assert!(
        prompt.starts_with("/loom:wayfinder resolve Plugin API shape\n"),
        "{prompt}"
    );
    for part in [
        "What does a plugin see of Loom?",
        "## The Map: Plugin system",
        "Loom loads plugins.",
        "Plugins run in a sandbox.",
        "**Sandbox spike** (prototype, waiting on Which sandbox)",
        "- How plugins are distributed",
        "- A plugin marketplace",
    ] {
        assert!(prompt.contains(part), "the prompt lacks {part:?}:\n{prompt}");
    }

    app.get(format!("/maps/{}", map.id))
        .await
        .assert_inertia()
        .equals("decisions.frontier.1.title", "Plugin API shape")
        .equals("decisions.frontier.1.state", decision_state::RUNNING)
        .equals("sessions.2.id", session.id)
        .equals("sessions.2.kind", kind::DECISION)
        .equals("sessions.2.details.branch", &branch);

    // Started once only; and neither a blocked nor an AFK Decision is the user's to start.
    for title in ["Plugin API shape", "Sandbox spike", "Which sandbox"] {
        let decision = decision_titled(map.id, title).await;
        app.post(format!("/decisions/{}/start", decision.id))
            .await
            .assert_redirect();
    }

    assert_eq!(
        Session::query()
            .filter(Session::kind.eq(kind::DECISION))
            .count()
            .await
            .unwrap(),
        2,
        "the user's Decision, and the AFK one Loom started itself"
    );
    assert_eq!(
        decision_titled(map.id, "Sandbox spike").await.state,
        decision_state::OPEN
    );
}

#[laravel::test]
async fn a_decision_runs_as_the_projects_stages_decision_says(app: Application) {
    let map = start_map(
        &app,
        "decision-config",
        &[(
            "config.yaml",
            "stages:\n  decision:\n    skill: house:wayfinder\n    permission_mode: acceptEdits\n",
        )],
    )
    .await;
    let chart = chart_session(map.id).await;
    session_in_state(chart.id, state::IDLE).await;
    call_tool(&app, &chart, "submit_map", charted("Loom loads plugins.")).await;
    decide(&app, &pending_draft(map.id).await, json!({ "decision": "approve" })).await;

    let (_, session) = start_decision(&app, map.id, "Plugin API shape").await;

    assert_eq!(session.permission_mode, "acceptEdits");
    assert!(
        transcript(session.id).await[0].data["text"]
            .as_str()
            .unwrap()
            .starts_with("/house:wayfinder resolve Plugin API shape")
    );

    let afk = decision_titled(map.id, "Which sandbox").await;
    let afk_session = Session::find_or_fail(afk.session_id.expect("Loom started the AFK Decision"))
        .await
        .unwrap();
    assert_eq!(
        afk_session.permission_mode, "acceptEdits",
        "a declared permission mode holds for AFK Decisions too"
    );
}

#[laravel::test]
async fn resolving_a_decision_merges_its_work_into_the_maps_branch_and_advances_the_frontier(app: Application) {
    let map = wayfinding(
        &app,
        "decision-resolve",
        json!([grilling("Plugin API shape", &[]), grilling("Plugin manifest", &[1])]),
    )
    .await;
    let project = Project::find_or_fail(map.project_id).await.unwrap();

    let blocked = decision_titled(map.id, "Plugin manifest").await;
    app.post(format!("/decisions/{}/start", blocked.id))
        .await
        .assert_redirect();
    assert_eq!(
        decision_titled(map.id, "Plugin manifest").await.state,
        decision_state::OPEN,
        "a Decision that isn't on the frontier can't start"
    );

    let (decision, session) = start_decision(&app, map.id, "Plugin API shape").await;
    let worktree = decision.worktree_path.clone().unwrap();
    let branch = decision.branch.clone().unwrap();
    commit_file(&worktree, "docs/adr/0001-plugin-api.md", "# Plugins see a narrow API\n");
    std::fs::write(Path::new(&worktree).join("GLOSSARY.md"), "**Plugin**: an extension.\n").unwrap();

    // Only the Decision's own Session resolves it.
    let chart = chart_session(map.id).await;
    assert_eq!(resolve(&app, &chart, "Narrow API").await["isError"], true);
    let refused = call_tool(&app, &session, "resolve_decision", json!({ "answer": "Narrow." })).await;
    assert_eq!(refused["isError"], true, "a resolution needs its gist");

    let resolution = resolve(&app, &session, "Plugins see a narrow API").await;
    assert_eq!(resolution["isError"], false, "{resolution}");
    let decision = resolved(map.id, "Plugin API shape").await;

    assert_eq!(decision.gist.as_deref(), Some("Plugins see a narrow API"));
    assert_eq!(
        decision.answer.as_deref(),
        Some("We decided: Plugins see a narrow API.")
    );
    for file in ["docs/adr/0001-plugin-api.md", "GLOSSARY.md"] {
        assert!(
            Path::new(&map.worktree_path).join(file).exists(),
            "{file} joined the Map's branch, committed or not"
        );
    }
    assert_eq!(git(Path::new(&map.worktree_path), &["status", "--porcelain"]), "");
    assert_eq!(session_in_state(session.id, state::ENDED).await.state, state::ENDED);
    eventually("the Decision's Worktree and branch to be removed", async || {
        let branch_left = git(Path::new(&project.path), &["branch", "--list", &branch]);

        (!Path::new(&worktree).exists() && branch_left.is_empty()).then_some(())
    })
    .await;
    assert_eq!(Map::find_or_fail(map.id).await.unwrap().error, None);

    app.get(format!("/maps/{}", map.id))
        .await
        .assert_inertia()
        .equals("decisions.so_far.0.title", "Plugin API shape")
        .equals("decisions.so_far.0.gist", "Plugins see a narrow API")
        .equals("decisions.frontier.0.title", "Plugin manifest")
        .equals("decisions.blocked", json!([]));

    let again = resolve(&app, &session, "Something else").await;
    assert_eq!(again["isError"], true, "a resolved Decision resolves once");

    // Its blocker resolved, the next Decision starts, cut from the Map's branch as it now is.
    let (next, _) = start_decision(&app, map.id, "Plugin manifest").await;
    assert!(
        Path::new(&next.worktree_path.unwrap())
            .join("docs/adr/0001-plugin-api.md")
            .exists()
    );
}

#[laravel::test]
async fn a_conflicting_resolution_goes_back_to_the_decisions_session(app: Application) {
    let map = wayfinding(
        &app,
        "decision-conflict",
        json!([grilling("Plugin API shape", &[]), grilling("Plugin manifest", &[])]),
    )
    .await;

    // Several HITL Decisions can run at once.
    let (first, first_session) = start_decision(&app, map.id, "Plugin API shape").await;
    let (second, second_session) = start_decision(&app, map.id, "Plugin manifest").await;
    let second_worktree = second.worktree_path.clone().unwrap();

    commit_file(
        &first.worktree_path.clone().unwrap(),
        "GLOSSARY.md",
        "**Plugin**: an extension.\n",
    );
    commit_file(
        &second_worktree,
        "GLOSSARY.md",
        "**Manifest**: what a plugin declares.\n",
    );

    resolve(&app, &first_session, "Narrow API").await;
    resolved(map.id, "Plugin API shape").await;

    let conflicted = resolve(&app, &second_session, "A TOML manifest").await;
    assert_eq!(conflicted["isError"], false, "{conflicted}");
    eventually("the conflict to be sent back", async || {
        last_message_to(second_session.id)
            .await
            .contains("they conflict with yours")
            .then_some(())
    })
    .await;
    assert_eq!(
        decision_titled(map.id, "Plugin manifest").await.state,
        decision_state::RUNNING
    );
    assert_eq!(
        git(Path::new(&second_worktree), &["status", "--porcelain"]),
        "",
        "the failed merge was undone"
    );

    // The Session merges the Map's branch and resolves the conflict, as an agent would.
    let _ = std::process::Command::new("git")
        .args(["merge", &map.branch])
        .current_dir(&second_worktree)
        .output();
    commit_file(
        &second_worktree,
        "GLOSSARY.md",
        "**Manifest**: what a plugin declares.\n**Plugin**: an extension.\n",
    );
    session_in_state(second_session.id, state::IDLE).await;
    resolve(&app, &second_session, "A TOML manifest").await;
    resolved(map.id, "Plugin manifest").await;

    assert_eq!(
        std::fs::read_to_string(Path::new(&map.worktree_path).join("GLOSSARY.md")).unwrap(),
        "**Manifest**: what a plugin declares.\n**Plugin**: an extension.\n"
    );
}

#[laravel::test]
async fn ending_a_map_ends_its_decision_sessions_and_removes_their_worktrees_and_branches(app: Application) {
    let map = wayfinding(&app, "decision-end", json!([grilling("Plugin API shape", &[])])).await;
    let project = Project::find_or_fail(map.project_id).await.unwrap();
    let (decision, session) = start_decision(&app, map.id, "Plugin API shape").await;

    app.delete(format!("/maps/{}", map.id)).await.assert_redirect();
    settled(map.id).await;

    assert_eq!(Session::find_or_fail(session.id).await.unwrap().state, state::ENDED);
    assert!(!Path::new(&decision.worktree_path.unwrap()).exists());
    assert_eq!(
        git(Path::new(&project.path), &["branch", "--list", "loom/*"]),
        "",
        "the Map's and its Decision's branches are left behind"
    );
    assert_eq!(resolve(&app, &session, "Too late").await["isError"], true);
}

async fn running(map_id: i64, title: &str) -> Decision {
    eventually("the Decision to start", async || {
        Some(decision_titled(map_id, title).await).filter(|decision| decision.state == decision_state::RUNNING)
    })
    .await
}

async fn decision_sessions(map_id: i64) -> Vec<Session> {
    Session::query()
        .filter(Session::map_id.eq(map_id) & Session::kind.eq(kind::DECISION))
        .order_by(Session::id.asc())
        .get()
        .await
        .unwrap()
}

#[laravel::test]
async fn afk_decisions_start_by_themselves_up_to_the_parallel_limit_and_hitl_ones_wait(app: Application) {
    let map = wayfinding_with(
        &app,
        "decision-afk",
        &[(
            "config.yaml",
            "base_branch: main
parallel_tickets: 2
",
        )],
        json!([
            research("Which sandbox", &[]),
            research("Sandbox prior art", &[]),
            research("Sandbox licences", &[]),
            grilling("Plugin API shape", &[]),
            research("Plugin loading", &[4]),
        ]),
    )
    .await;

    let states = async || {
        let mut states = Vec::new();
        for title in [
            "Which sandbox",
            "Sandbox prior art",
            "Sandbox licences",
            "Plugin API shape",
            "Plugin loading",
        ] {
            states.push(decision_titled(map.id, title).await.state);
        }
        states
    };
    assert_eq!(
        states().await,
        [
            decision_state::RUNNING,
            decision_state::RUNNING,
            decision_state::OPEN,
            decision_state::OPEN,
            decision_state::OPEN,
        ],
        "two AFK Decisions start, no more; the HITL one waits for the user"
    );

    let first = decision_titled(map.id, "Which sandbox").await;
    let session = session_in_state(first.session_id.unwrap(), state::IDLE).await;
    assert_eq!(session.kind, kind::DECISION);
    assert_eq!(session.decision_id, Some(first.id));
    assert_eq!(session.cwd, first.worktree_path.clone().unwrap());
    assert_eq!(
        session.permission_mode, "auto",
        "nobody is there to approve an AFK Decision's edits"
    );
    let prompt = transcript(session.id).await[0].data["text"]
        .as_str()
        .unwrap()
        .to_owned();
    assert!(
        prompt.starts_with(
            "/loom:wayfinder resolve Which sandbox
"
        ),
        "{prompt}"
    );
    assert!(prompt.contains("Kind: research, AFK"), "{prompt}");

    resolve(&app, &session, "Wasmtime").await;
    resolved(map.id, "Which sandbox").await;
    running(map.id, "Sandbox licences").await;

    assert_eq!(
        states().await,
        [
            decision_state::RESOLVED,
            decision_state::RUNNING,
            decision_state::RUNNING,
            decision_state::OPEN,
            decision_state::OPEN,
        ],
        "the resolution makes room for the next AFK Decision"
    );
    assert_eq!(decision_sessions(map.id).await.len(), 3);

    // Running HITL Decisions are the user's to start, and don't count against the limit.
    let (_, hitl_session) = start_decision(&app, map.id, "Plugin API shape").await;
    assert_eq!(hitl_session.permission_mode, "default");
    resolve(&app, &hitl_session, "A narrow API").await;
    resolved(map.id, "Plugin API shape").await;

    assert_eq!(
        decision_titled(map.id, "Plugin loading").await.state,
        decision_state::OPEN,
        "two AFK Decisions are still running"
    );

    let second = decision_titled(map.id, "Sandbox prior art").await;
    let second_session = session_in_state(second.session_id.unwrap(), state::IDLE).await;
    // Unblocked by the HITL Decision, the AFK one starts once there's room.
    resolve(&app, &second_session, "Nothing to reuse").await;
    resolved(map.id, "Sandbox prior art").await;
    running(map.id, "Plugin loading").await;
}

#[laravel::test]
async fn afk_decisions_wait_while_the_usage_limit_is_reached_and_start_once_it_resets(app: Application) {
    app.post("/chats")
        .json(json!({ "prompt": "hit the limit" }))
        .await
        .assert_redirect();
    session_in_state(latest_session().await.id, state::INTERRUPTED).await;

    let map = wayfinding(&app, "decision-held", json!([research("Which sandbox", &[])])).await;

    assert_eq!(
        decision_titled(map.id, "Which sandbox").await.state,
        decision_state::OPEN
    );
    app.tick("start-held-decisions").await.unwrap();
    assert_eq!(
        decision_titled(map.id, "Which sandbox").await.state,
        decision_state::OPEN,
        "still held while the limit is reached"
    );
    assert!(decision_sessions(map.id).await.is_empty());

    app.travel(2.hours());
    app.tick("start-held-decisions").await.unwrap();

    let decision = decision_titled(map.id, "Which sandbox").await;
    assert_eq!(decision.state, decision_state::RUNNING);
    assert_eq!(decision_sessions(map.id).await.len(), 1);
}

fn prototype(title: &str, blocked_by: &[i64]) -> Value {
    json!({
        "title": title,
        "question": format!("{title}?"),
        "kind": "prototype",
        "hitl": true,
        "blocked_by": blocked_by,
    })
}

/// A wayfinding Map whose repository has a bare `origin`, so a test can tell what was pushed.
async fn wayfinding_with_origin(app: &Application, name: &str, decisions: Value) -> (Map, std::path::PathBuf) {
    let checkout = repository(name);
    let origin = std::env::temp_dir().join(format!("loom-test-{name}-origin-{}", laravel::str::random(8)));
    git(
        &checkout,
        &["init", "-q", "--bare", "-b", "main", &origin.display().to_string()],
    );
    git(&checkout, &["remote", "add", "origin", &origin.display().to_string()]);
    git(&checkout, &["push", "-q", "origin", "main"]);

    let project = register(app, &checkout).await;
    let map = post_map(app, &project).await;
    let chart = chart_session(map.id).await;
    session_in_state(chart.id, state::IDLE).await;

    let mut chart_with = charted("Loom loads plugins.");
    chart_with["decisions"] = decisions;
    let submitted = call_tool(app, &chart, "submit_map", chart_with).await;
    assert_eq!(submitted["isError"], false, "{submitted}");
    decide(app, &pending_draft(map.id).await, json!({ "decision": "approve" })).await;

    (Map::find_or_fail(map.id).await.unwrap(), origin)
}

#[laravel::test]
async fn resolving_a_prototype_decision_moves_its_code_to_a_local_prototype_branch(app: Application) {
    let (map, origin) = wayfinding_with_origin(
        &app,
        "decision-prototype",
        json!([prototype("Sandbox spike", &[]), grilling("Plugin API shape", &[1])]),
    )
    .await;
    let project = Project::find_or_fail(map.project_id).await.unwrap();
    let repository = Path::new(&project.path);
    let map_head = git(repository, &["rev-parse", &map.branch]);

    let (decision, session) = start_decision(&app, map.id, "Sandbox spike").await;
    let worktree = decision.worktree_path.clone().unwrap();
    let branch = decision.branch.clone().unwrap();
    commit_file(&worktree, "prototype/sandbox.html", "<p>PROTOTYPE</p>\n");
    std::fs::write(Path::new(&worktree).join("prototype/notes.md"), "Starts in 4ms.\n").unwrap();

    let resolution = call_tool(
        &app,
        &session,
        "resolve_decision",
        json!({ "answer": "The sandbox starts in 4ms: fast enough.", "gist": "Fast enough" }),
    )
    .await;
    assert_eq!(resolution["isError"], false, "{resolution}");
    let decision = resolved(map.id, "Sandbox spike").await;

    let prototype_branch = format!("prototype/{}-sandbox-spike", map.slug);
    assert_eq!(decision.prototype_branch.as_deref(), Some(prototype_branch.as_str()));
    assert_eq!(
        decision.answer.as_deref(),
        Some("The sandbox starts in 4ms: fast enough.")
    );
    for file in ["prototype/sandbox.html", "prototype/notes.md"] {
        assert!(
            !git(repository, &["ls-tree", "-r", "--name-only", &prototype_branch, file]).is_empty(),
            "{file} is on the Prototype branch, committed or not"
        );
    }

    let changed = eventually("the resolution to be published", async || {
        let changed = git(repository, &["diff", "--name-only", &map_head, &map.branch]);

        (!changed.is_empty()).then_some(changed)
    })
    .await;
    assert_eq!(
        changed,
        format!(
            "docs/efforts/{slug}/decisions/01-sandbox-spike.md\ndocs/efforts/{slug}/map.md",
            slug = map.slug
        ),
        "nothing on the Map's branch but its Local Tracker files"
    );
    assert!(!Path::new(&map.worktree_path).join("prototype").exists());
    assert_eq!(session_in_state(session.id, state::ENDED).await.state, state::ENDED);
    eventually("the Decision's Worktree and branch to be removed", async || {
        let branch_left = git(repository, &["branch", "--list", &branch]);

        (!Path::new(&worktree).exists() && branch_left.is_empty()).then_some(())
    })
    .await;
    assert_eq!(
        git(&origin, &["branch", "--list", "prototype/*"]),
        "",
        "Prototype branches are never pushed"
    );
    assert_eq!(Map::find_or_fail(map.id).await.unwrap().error, None);

    app.get(format!("/maps/{}", map.id))
        .await
        .assert_inertia()
        .equals("decisions.so_far.0.title", "Sandbox spike")
        .equals("decisions.so_far.0.gist", "Fast enough")
        .equals("decisions.so_far.0.prototype_branch", &prototype_branch)
        .equals("decisions.frontier.0.title", "Plugin API shape");

    // The next Decision starts from the Map's branch, which the prototype never joined.
    let (next, _) = start_decision(&app, map.id, "Plugin API shape").await;
    assert!(!Path::new(&next.worktree_path.unwrap()).join("prototype").exists());
}

#[laravel::test]
async fn ending_a_map_deletes_its_prototype_branches(app: Application) {
    let map = wayfinding(&app, "decision-prototype-end", json!([prototype("Sandbox spike", &[])])).await;
    let project = Project::find_or_fail(map.project_id).await.unwrap();
    let (decision, session) = start_decision(&app, map.id, "Sandbox spike").await;
    commit_file(
        &decision.worktree_path.unwrap(),
        "prototype/sandbox.html",
        "<p>PROTOTYPE</p>\n",
    );
    resolve(&app, &session, "Fast enough").await;
    let decision = resolved(map.id, "Sandbox spike").await;
    let prototype_branch = decision.prototype_branch.expect("a Prototype branch");
    assert_eq!(
        git(Path::new(&project.path), &["branch", "--list", &prototype_branch]).trim_start_matches(['*', '+', ' ']),
        prototype_branch
    );

    app.delete(format!("/maps/{}", map.id)).await.assert_redirect();
    let ended = settled(map.id).await;

    assert_eq!(ended.error, None);
    assert_eq!(
        git(Path::new(&project.path), &["branch", "--list", "prototype/*"]),
        "",
        "the Prototype branch is left behind"
    );
    assert_eq!(git(Path::new(&project.path), &["branch", "--list", "loom/*"]), "");
}

/// Resolves the Decision with a resolution that also reshapes the Map, and waits until it is resolved.
async fn resolve_with(app: &Application, map_id: i64, session: &Session, title: &str, reshaping: Value) -> Decision {
    let mut resolution = json!({ "answer": "We decided: narrow.", "gist": "Narrow" });
    resolution
        .as_object_mut()
        .unwrap()
        .extend(reshaping.as_object().unwrap().clone());

    let resolved_with = call_tool(app, session, "resolve_decision", resolution).await;
    assert_eq!(resolved_with["isError"], false, "{resolved_with}");

    resolved(map_id, title).await
}

#[laravel::test]
async fn a_resolution_charts_new_decisions_blocked_by_name_or_by_position(app: Application) {
    let map = wayfinding(
        &app,
        "resolution-decisions",
        json!([grilling("Plugin API shape", &[]), grilling("Plugin manifest", &[])]),
    )
    .await;
    let (_, session) = start_decision(&app, map.id, "Plugin API shape").await;

    resolve_with(
        &app,
        map.id,
        &session,
        "Plugin API shape",
        json!({
            "decisions": [
                {
                    "title": "Manifest format",
                    "question": "Which format does a manifest use?",
                    "kind": "grilling",
                    "hitl": true,
                    "blocked_by": ["Plugin manifest"],
                },
                {
                    "title": "Which loader",
                    "question": "Which library loads a manifest?",
                    "kind": "research",
                    "hitl": false,
                    "blocked_by": [1, "Plugin API shape"],
                },
            ],
        }),
    )
    .await;

    let format = decision_titled(map.id, "Manifest format").await;
    assert_eq!(format.position, 3);
    assert_eq!(format.kind, decision_kind::GRILLING);
    assert!(format.hitl);
    assert_eq!(format.state, decision_state::OPEN);
    assert_eq!(format.blockers(), vec![2]);

    let loader = decision_titled(map.id, "Which loader").await;
    assert_eq!(loader.position, 4);
    assert_eq!(loader.question, "Which library loads a manifest?");
    assert_eq!(loader.kind, decision_kind::RESEARCH);
    assert!(!loader.hitl);
    assert_eq!(loader.blockers(), vec![3, 1]);

    app.get(format!("/maps/{}", map.id))
        .await
        .assert_inertia()
        .equals("decisions.so_far.0.title", "Plugin API shape")
        .equals("decisions.frontier.0.title", "Plugin manifest")
        .equals("decisions.blocked.0.title", "Manifest format")
        .equals("decisions.blocked.0.waits_on", json!(["Plugin manifest"]))
        .equals("decisions.blocked.1.title", "Which loader")
        .equals(
            "decisions.blocked.1.blocked_by",
            json!(["Plugin API shape", "Manifest format"]),
        )
        .equals("decisions.blocked.1.waits_on", json!(["Manifest format"]));
}

#[laravel::test]
async fn a_resolution_graduates_fog_and_adds_fog(app: Application) {
    let map = wayfinding(&app, "resolution-fog", json!([grilling("Plugin API shape", &[])])).await;
    assert_eq!(map.fog, json!(["How plugins are distributed"]));
    let (_, session) = start_decision(&app, map.id, "Plugin API shape").await;

    resolve_with(
        &app,
        map.id,
        &session,
        "Plugin API shape",
        json!({
            "decisions": [grilling("Distribution channel", &[])],
            "fog_graduated": ["How plugins are distributed"],
            "fog_added": ["How plugins are updated", "How plugins are signed"],
        }),
    )
    .await;

    assert_eq!(
        Map::find_or_fail(map.id).await.unwrap().fog,
        json!(["How plugins are updated", "How plugins are signed"])
    );

    app.get(format!("/maps/{}", map.id))
        .await
        .assert_inertia()
        .equals("map.fog", json!(["How plugins are updated", "How plugins are signed"]))
        .equals("decisions.frontier.0.title", "Distribution channel");
}

#[laravel::test]
async fn a_resolution_rules_decisions_out_of_scope_or_invalidates_them_with_their_reason(app: Application) {
    let map = wayfinding(
        &app,
        "resolution-ruled-out",
        json!([
            grilling("Plugin API shape", &[]),
            grilling("Plugin marketplace", &[]),
            grilling("Legacy hooks", &[]),
            grilling("Plugin docs", &[2, 3]),
        ]),
    )
    .await;
    let (_, session) = start_decision(&app, map.id, "Plugin API shape").await;

    resolve_with(
        &app,
        map.id,
        &session,
        "Plugin API shape",
        json!({
            "out_of_scope": [{ "decision": "Plugin marketplace", "reason": "Beyond the Destination." }],
            "invalidated": [{ "decision": "Legacy hooks", "reason": "The narrow API replaces hooks." }],
        }),
    )
    .await;

    let marketplace = decision_titled(map.id, "Plugin marketplace").await;
    assert_eq!(marketplace.state, decision_state::OUT_OF_SCOPE);
    assert_eq!(marketplace.reason.as_deref(), Some("Beyond the Destination."));
    let hooks = decision_titled(map.id, "Legacy hooks").await;
    assert_eq!(hooks.state, decision_state::INVALIDATED);
    assert_eq!(hooks.reason.as_deref(), Some("The narrow API replaces hooks."));

    app.get(format!("/maps/{}", map.id))
        .await
        .assert_inertia()
        .equals("decisions.ruled_out.0.title", "Plugin marketplace")
        .equals("decisions.ruled_out.0.state", decision_state::OUT_OF_SCOPE)
        .equals("decisions.ruled_out.0.reason", "Beyond the Destination.")
        .equals("decisions.ruled_out.1.title", "Legacy hooks")
        .equals("decisions.ruled_out.1.state", decision_state::INVALIDATED)
        .equals("decisions.ruled_out.1.reason", "The narrow API replaces hooks.")
        .equals("decisions.frontier.0.title", "Plugin docs")
        .equals("decisions.blocked", json!([]));

    // Ruled out, they no longer block: the Decision they blocked starts.
    let (_, docs_session) = start_decision(&app, map.id, "Plugin docs").await;
    let prompt = transcript(docs_session.id).await[0].data["text"]
        .as_str()
        .unwrap()
        .to_owned();
    for part in [
        "**Plugin marketplace**: Beyond the Destination.",
        "**Legacy hooks** (invalidated): The narrow API replaces hooks.",
    ] {
        assert!(prompt.contains(part), "the prompt lacks {part:?}:\n{prompt}");
    }
}

#[laravel::test]
async fn a_resolution_naming_unknown_decisions_or_pointing_forward_is_refused(app: Application) {
    let map = wayfinding(
        &app,
        "resolution-refused",
        json!([
            grilling("Plugin API shape", &[]),
            grilling("Plugin manifest", &[]),
            grilling("Plugin docs", &[]),
        ]),
    )
    .await;
    let (_, session) = start_decision(&app, map.id, "Plugin API shape").await;
    let (_, _) = start_decision(&app, map.id, "Plugin manifest").await;

    let named = |blocked_by: Value| {
        json!({ "decisions": [{
        "title": "Manifest format",
        "question": "Which format?",
        "kind": "grilling",
        "hitl": true,
        "blocked_by": blocked_by,
    }] })
    };

    for (reshaping, refusal) in [
        (named(json!(["Plugin sandbox"])), "the Map has no Decision called that"),
        (named(json!([1])), "must point to a Decision earlier"),
        (named(json!([0])), "must point to a Decision earlier"),
        (
            json!({ "decisions": [grilling("Plugin docs", &[])] }),
            "Two Decisions are called \"Plugin docs\"",
        ),
        (
            json!({ "decisions": [grilling("Manifest format", &[2]), grilling("Manifest loader", &[])] }),
            "must point to a Decision earlier",
        ),
        (
            json!({ "out_of_scope": [{ "decision": "Plugin sandbox", "reason": "Not needed." }] }),
            "no Decision called \"Plugin sandbox\"",
        ),
        (
            json!({ "invalidated": [{ "decision": "Plugin docs" }] }),
            "needs the `decision` it rules out, by title, and the `reason`",
        ),
        (
            json!({ "invalidated": [{ "decision": "Plugin API shape", "reason": "Moot." }] }),
            "the Decision you are resolving",
        ),
        (
            json!({ "out_of_scope": [{ "decision": "Plugin manifest", "reason": "Too far." }] }),
            "isn't open",
        ),
        (
            json!({ "fog_graduated": ["How plugins are shipped"] }),
            "isn't on the Map's Not yet specified list",
        ),
    ] {
        let mut resolution = json!({ "answer": "Narrow.", "gist": "Narrow" });
        resolution
            .as_object_mut()
            .unwrap()
            .extend(reshaping.as_object().unwrap().clone());

        let refused = call_tool(&app, &session, "resolve_decision", resolution).await;

        assert_eq!(refused["isError"], true, "{reshaping} was taken");
        let text = refused["content"][0]["text"].as_str().unwrap();
        assert!(text.contains(refusal), "{reshaping} was refused with {text:?}");
    }

    assert_eq!(
        decision_titled(map.id, "Plugin API shape").await.state,
        decision_state::RUNNING
    );
    assert_eq!(
        Decision::query()
            .filter(Decision::map_id.eq(map.id))
            .count()
            .await
            .unwrap(),
        3
    );
    assert_eq!(
        Map::find_or_fail(map.id).await.unwrap().fog,
        json!(["How plugins are distributed"])
    );
}

#[laravel::test]
async fn reopening_a_resolved_decision_puts_it_back_to_open_with_its_old_answer(app: Application) {
    let map = wayfinding(
        &app,
        "decision-reopen",
        json!([grilling("Plugin API shape", &[]), grilling("Plugin manifest", &[1])]),
    )
    .await;
    let (decision, session) = start_decision(&app, map.id, "Plugin API shape").await;

    // Only a resolved Decision reopens.
    app.post(format!("/decisions/{}/reopen", decision.id))
        .await
        .assert_redirect();
    assert_eq!(
        decision_titled(map.id, "Plugin API shape").await.state,
        decision_state::RUNNING
    );

    resolve(&app, &session, "Plugins see a narrow API").await;
    resolved(map.id, "Plugin API shape").await;

    app.post(format!("/decisions/{}/reopen", decision.id))
        .await
        .assert_redirect();

    let reopened = decision_titled(map.id, "Plugin API shape").await;
    assert_eq!(reopened.state, decision_state::OPEN);
    assert_eq!(reopened.gist.as_deref(), Some("Plugins see a narrow API"));
    assert_eq!(
        reopened.answer.as_deref(),
        Some("We decided: Plugins see a narrow API.")
    );

    app.get(format!("/maps/{}", map.id))
        .await
        .assert_inertia()
        .equals("decisions.so_far", json!([]))
        .equals("decisions.frontier.0.title", "Plugin API shape")
        .equals("decisions.frontier.0.state", decision_state::OPEN)
        .equals("decisions.frontier.0.gist", "Plugins see a narrow API")
        .equals("decisions.frontier.0.answer", "We decided: Plugins see a narrow API.")
        .equals("decisions.blocked.0.title", "Plugin manifest")
        .equals("decisions.blocked.0.waits_on", json!(["Plugin API shape"]));

    // Started again, its Session knows the answer it is revisiting.
    let (_, again) = start_decision(&app, map.id, "Plugin API shape").await;
    let prompt = transcript(again.id).await[0].data["text"].as_str().unwrap().to_owned();
    assert!(
        prompt.contains("The user reopened this Decision to revisit it. It was resolved before as:\n\nWe decided: Plugins see a narrow API."),
        "{prompt}"
    );

    resolve(&app, &again, "Plugins see a wide API").await;
    let resolved_again = resolved(map.id, "Plugin API shape").await;
    assert_eq!(resolved_again.gist.as_deref(), Some("Plugins see a wide API"));
}

/// Waits until Loom is done moving the Map on: a scheduler run waits for the Map's lock, which a
/// resolution holds until it has scheduled what comes next or handed the Map off.
async fn after_scheduling(app: &Application) {
    app.tick("start-held-decisions").await.unwrap();
}

async fn hand_off_sessions(map_id: i64) -> Vec<Session> {
    Session::query()
        .filter(Session::map_id.eq(map_id) & Session::kind.eq(kind::HAND_OFF))
        .get()
        .await
        .unwrap()
}

/// Waits for the Map to hand off and its hand-off Session to have its prompt.
async fn handing_off(map_id: i64) -> Session {
    eventually("the Map to hand off", async || {
        Map::find(map_id)
            .await
            .unwrap()
            .filter(|map| map.state == map_state::HANDING_OFF)
    })
    .await;
    let session = Session::first_where(Session::map_id.eq(map_id) & Session::kind.eq(kind::HAND_OFF))
        .await
        .unwrap()
        .expect("the hand-off Session");
    eventually("the hand-off prompt", async || {
        (!transcript(session.id).await.is_empty()).then_some(())
    })
    .await;

    session_in_state(session.id, state::IDLE).await
}

#[laravel::test]
async fn the_map_hands_off_once_nothing_is_open_or_running_and_the_fog_is_empty(app: Application) {
    let map = wayfinding(
        &app,
        "hand-off",
        json!([grilling("Plugin API shape", &[]), grilling("Plugin manifest", &[])]),
    )
    .await;
    let (_, api_session) = start_decision(&app, map.id, "Plugin API shape").await;
    let (_, manifest_session) = start_decision(&app, map.id, "Plugin manifest").await;

    resolve_with(
        &app,
        map.id,
        &api_session,
        "Plugin API shape",
        json!({ "fog_graduated": ["How plugins are distributed"] }),
    )
    .await;
    after_scheduling(&app).await;

    assert_eq!(
        Map::find_or_fail(map.id).await.unwrap().state,
        map_state::WAYFINDING,
        "the fog is gone, but a Decision is still running"
    );
    assert!(hand_off_sessions(map.id).await.is_empty());

    resolve(&app, &manifest_session, "A TOML manifest").await;
    let hand_off = handing_off(map.id).await;

    let map = Map::find_or_fail(map.id).await.unwrap();
    assert_eq!(map.state, map_state::HANDING_OFF);
    assert_eq!(hand_off.cwd, map.worktree_path);
    assert_eq!(hand_off.permission_mode, "default");
    assert_eq!(hand_off_sessions(map.id).await.len(), 1);
    assert!(
        on_map_branch(&map, &format!("docs/efforts/{}/map.md", map.slug)).contains("\nstatus: handing_off\n"),
        "the Local Tracker's Map says it hands off"
    );

    let prompt = transcript(hand_off.id).await[0].data["text"]
        .as_str()
        .unwrap()
        .to_owned();
    assert!(prompt.starts_with("/loom:to-efforts Plugin system\n"), "{prompt}");
    for part in [
        "### Destination\n\nLoom loads plugins.",
        "Plugins run in a sandbox.",
        "**Plugin manifest**: A TOML manifest",
        "## The resolved Decisions\n\n### Plugin API shape\n\nKind: grilling\n\nPlugin API shape?\n\n**Answer**\n\nWe decided: narrow.",
        "### Plugin manifest\n\nKind: grilling\n\nPlugin manifest?\n\n**Answer**\n\nWe decided: A TOML manifest.",
    ] {
        assert!(prompt.contains(part), "the prompt lacks {part:?}:\n{prompt}");
    }

    app.get(format!("/maps/{}", map.id))
        .await
        .assert_inertia()
        .equals("map.state", map_state::HANDING_OFF)
        .equals("sessions.3.kind", kind::HAND_OFF);
}

#[laravel::test]
async fn fog_left_on_the_map_keeps_it_wayfinding(app: Application) {
    let map = wayfinding(&app, "hand-off-fog", json!([grilling("Plugin API shape", &[])])).await;
    let (decision, session) = start_decision(&app, map.id, "Plugin API shape").await;

    resolve(&app, &session, "A narrow API").await;
    resolved(map.id, "Plugin API shape").await;
    after_scheduling(&app).await;

    assert_eq!(
        Map::find_or_fail(map.id).await.unwrap().state,
        map_state::WAYFINDING,
        "no Decision is open, but the fog is not cleared"
    );
    assert!(hand_off_sessions(map.id).await.is_empty());

    app.post(format!("/decisions/{}/reopen", decision.id))
        .await
        .assert_redirect();
    let (_, again) = start_decision(&app, map.id, "Plugin API shape").await;
    resolve_with(
        &app,
        map.id,
        &again,
        "Plugin API shape",
        json!({ "fog_graduated": ["How plugins are distributed"] }),
    )
    .await;

    handing_off(map.id).await;
    assert_eq!(Map::find_or_fail(map.id).await.unwrap().state, map_state::HANDING_OFF);
}

/// A Map with its one Decision resolved and its fog cleared, so its hand-off Session is open.
async fn handed_off(app: &Application, name: &str) -> (Map, Session) {
    let map = wayfinding(
        app,
        name,
        json!([grilling("Plugin API shape", &[]), grilling("Plugin manifest", &[])]),
    )
    .await;
    let (_, first) = start_decision(app, map.id, "Plugin API shape").await;
    resolve_with(
        app,
        map.id,
        &first,
        "Plugin API shape",
        json!({ "fog_graduated": ["How plugins are distributed"] }),
    )
    .await;
    let (_, second) = start_decision(app, map.id, "Plugin manifest").await;
    resolve(app, &second, "A TOML manifest").await;

    let session = handing_off(map.id).await;

    (Map::find_or_fail(map.id).await.unwrap(), session)
}

fn proposed(title: &str, route: &str, decisions: &[&str], blocked_by: &[i64]) -> Value {
    json!({
        "title": title,
        "idea": format!("Build {title}."),
        "route": route,
        "decisions": decisions,
        "blocked_by": blocked_by,
    })
}

async fn pending_efforts(map_id: i64) -> Draft {
    Draft::first_where(Draft::map_id.eq(map_id) & Draft::kind.eq("efforts") & Draft::status.eq("pending"))
        .await
        .unwrap()
        .expect("a pending Efforts Draft")
}

#[laravel::test]
async fn submit_efforts_drafts_the_efforts_and_sending_them_back_reaches_the_hand_off_session(app: Application) {
    let (map, session) = handed_off(&app, "efforts-draft").await;

    let submitted = call_tool(
        &app,
        &session,
        "submit_efforts",
        json!({ "efforts": [
            proposed("Plugin loader", "full", &["Plugin API shape", "Plugin manifest"], &[]),
            proposed("Manifest checks", "quick", &["Plugin manifest"], &[1]),
        ] }),
    )
    .await;
    assert_eq!(submitted["isError"], false, "{submitted}");
    let first = pending_efforts(map.id).await;
    assert_eq!(first.session_id, session.id);
    assert_eq!(first.effort_id, None);

    app.get(format!("/maps/{}", map.id))
        .await
        .assert_inertia()
        .equals("drafts.0.id", first.id)
        .equals("drafts.0.kind", "efforts")
        .equals("drafts.0.status", "pending")
        .equals("drafts.0.payload.efforts.0.title", "Plugin loader")
        .equals("drafts.0.payload.efforts.0.idea", "Build Plugin loader.")
        .equals("drafts.0.payload.efforts.0.route", "full")
        .equals(
            "drafts.0.payload.efforts.0.decisions",
            json!(["Plugin API shape", "Plugin manifest"]),
        )
        .equals("drafts.0.payload.efforts.1.blocked_by", json!([1]));

    decide(
        &app,
        &first,
        json!({ "decision": "request_changes", "feedback": "Fold the checks into the loader." }),
    )
    .await;

    assert!(
        last_message_to(session.id)
            .await
            .contains("Changes requested on the Efforts Draft:\n\nFold the checks into the loader.")
    );
    assert_eq!(Map::find_or_fail(map.id).await.unwrap().state, map_state::HANDING_OFF);
    session_in_state(session.id, state::IDLE).await;

    call_tool(
        &app,
        &session,
        "submit_efforts",
        json!({ "efforts": [proposed("Plugin loader", "quick", &["Plugin manifest"], &[])] }),
    )
    .await;
    let second = pending_efforts(map.id).await;
    assert_ne!(second.id, first.id);
    let first = Draft::find_or_fail(first.id).await.unwrap();
    assert_eq!(first.status, "superseded");
    assert_eq!(first.feedback.as_deref(), Some("Fold the checks into the loader."));
}

#[laravel::test]
async fn an_empty_list_of_efforts_is_accepted(app: Application) {
    let (map, session) = handed_off(&app, "efforts-none").await;

    let submitted = call_tool(&app, &session, "submit_efforts", json!({ "efforts": [] })).await;

    assert_eq!(submitted["isError"], false, "{submitted}");
    assert_eq!(pending_efforts(map.id).await.payload, json!({ "efforts": [] }));
}

#[laravel::test]
async fn submit_efforts_refuses_forward_blockers_unknown_decisions_and_routes(app: Application) {
    let (map, session) = handed_off(&app, "efforts-refused").await;

    for (efforts, refusal) in [
        (
            json!([
                proposed("Plugin loader", "full", &[], &[2]),
                proposed("Checks", "quick", &[], &[])
            ]),
            "earlier in the list",
        ),
        (
            json!([proposed("Plugin loader", "full", &[], &[1])]),
            "earlier in the list",
        ),
        (
            json!([proposed("Plugin loader", "full", &[], &[0])]),
            "earlier in the list",
        ),
        (
            json!([proposed("Plugin loader", "full", &["Plugin sandbox"], &[])]),
            "no resolved Decision called that",
        ),
        (json!([proposed("Plugin loader", "huge", &[], &[])]), "needs a `route`"),
        (
            json!([{ "title": "Plugin loader", "route": "full" }]),
            "needs a `title` and an `idea`",
        ),
    ] {
        let refused = call_tool(&app, &session, "submit_efforts", json!({ "efforts": efforts })).await;

        assert_eq!(refused["isError"], true, "{efforts} was taken");
        let text = refused["content"][0]["text"].as_str().unwrap();
        assert!(text.contains(refusal), "{efforts} was refused with {text:?}");
    }

    let unlisted = call_tool(&app, &session, "submit_efforts", json!({})).await;
    assert_eq!(unlisted["isError"], true);

    assert_eq!(
        Draft::query()
            .filter(Draft::map_id.eq(map.id) & Draft::kind.eq("efforts"))
            .count()
            .await
            .unwrap(),
        0
    );
}

#[laravel::test]
async fn submit_efforts_is_refused_before_the_map_hands_off(app: Application) {
    let map = wayfinding(&app, "efforts-early", json!([grilling("Plugin API shape", &[])])).await;
    let (_, session) = start_decision(&app, map.id, "Plugin API shape").await;
    let chart = chart_session(map.id).await;

    for early in [&session, &chart] {
        let refused = call_tool(&app, early, "submit_efforts", json!({ "efforts": [] })).await;

        assert_eq!(refused["isError"], true, "{}", early.kind);
    }

    assert_eq!(
        Draft::query()
            .filter(Draft::map_id.eq(map.id) & Draft::kind.eq("efforts"))
            .count()
            .await
            .unwrap(),
        0
    );
}

/// A file as the Map's branch holds it.
fn on_map_branch(map: &Map, file: &str) -> String {
    git(
        Path::new(&map.worktree_path),
        &["show", &format!("{}:{file}", map.branch)],
    ) + "\n"
}

#[laravel::test]
async fn the_local_tracker_publishes_the_map_and_its_decisions_on_the_maps_branch(app: Application) {
    let map = wayfinding(
        &app,
        "local-map",
        json!([
            grilling("Plugin API shape", &[]),
            grilling("Plugin manifest", &[1]),
            grilling("Plugin marketplace", &[]),
        ]),
    )
    .await;
    let folder = format!("docs/efforts/{}", map.slug);
    let worktree = Path::new(&map.worktree_path);

    assert_eq!(
        on_map_branch(&map, &format!("{folder}/map.md")),
        "---\n\
         title: Plugin system\n\
         status: wayfinding\n\
         decisions:\n\
         - 01-plugin-api-shape.md\n\
         - 02-plugin-manifest.md\n\
         - 03-plugin-marketplace.md\n\
         ---\n\n\
         ## Destination\n\nLoom loads plugins.\n\n\
         ## Notes\n\nPlugins run in a sandbox.\n\n\
         ## Decisions so far\n\nNone.\n\n\
         ## Not yet specified\n\n- How plugins are distributed\n\n\
         ## Out of scope\n\n- A plugin marketplace\n"
    );
    assert_eq!(
        on_map_branch(&map, &format!("{folder}/decisions/02-plugin-manifest.md")),
        "---\n\
         number: 2\n\
         title: Plugin manifest\n\
         kind: grilling\n\
         hitl: true\n\
         status: open\n\
         blocked_by:\n\
         - 1\n\
         prototype_branch: null\n\
         ---\n\n\
         ## Question\n\nPlugin manifest?\n"
    );
    assert_eq!(git(worktree, &["status", "--porcelain"]), "");
    assert_eq!(
        git(worktree, &["log", "-1", "--format=%an %s"]),
        "Loom docs: publish the Map of Plugin system"
    );

    // A resolution rewrites the Map and the Decisions it touched, on the Map's branch.
    let (decision, session) = start_decision(&app, map.id, "Plugin API shape").await;
    assert!(
        Path::new(&decision.worktree_path.clone().unwrap())
            .join(&folder)
            .join("map.md")
            .exists(),
        "a Decision starts with the Map's files"
    );
    resolve_with(
        &app,
        map.id,
        &session,
        "Plugin API shape",
        json!({
            "fog_graduated": ["How plugins are distributed"],
            "out_of_scope": [{ "decision": "Plugin marketplace", "reason": "Beyond the Destination." }],
        }),
    )
    .await;

    let map_file = eventually("the resolution to be published", async || {
        let published = on_map_branch(&map, &format!("{folder}/map.md"));

        published.contains("## Decisions so far\n\n- [").then_some(published)
    })
    .await;
    assert!(
        map_file.ends_with(
            "## Decisions so far\n\n\
             - [Plugin API shape](decisions/01-plugin-api-shape.md): Narrow\n\n\
             ## Not yet specified\n\nNone.\n\n\
             ## Out of scope\n\n\
             - A plugin marketplace\n\
             - [Plugin marketplace](decisions/03-plugin-marketplace.md): Beyond the Destination.\n"
        ),
        "{map_file}"
    );
    let answered = on_map_branch(&map, &format!("{folder}/decisions/01-plugin-api-shape.md"));
    assert!(answered.contains("\nstatus: resolved\n"), "{answered}");
    assert!(
        answered.ends_with("## Question\n\nPlugin API shape?\n\n## Answer\n\nWe decided: narrow.\n"),
        "{answered}"
    );
    let ruled_out = on_map_branch(&map, &format!("{folder}/decisions/03-plugin-marketplace.md"));
    assert!(ruled_out.contains("\nstatus: out_of_scope\n"), "{ruled_out}");
    assert!(
        ruled_out.ends_with("## Reason\n\nBeyond the Destination.\n"),
        "{ruled_out}"
    );
    assert_eq!(git(worktree, &["status", "--porcelain"]), "");
    assert_eq!(
        git(worktree, &["log", "-1", "--format=%an %s"]),
        "Loom docs: Plugin API shape is resolved"
    );

    // Reopened, the Decision is open again on the Tracker, its earlier answer still in view.
    app.post(format!("/decisions/{}/reopen", decision.id))
        .await
        .assert_redirect();

    let reopened = on_map_branch(&map, &format!("{folder}/decisions/01-plugin-api-shape.md"));
    assert!(reopened.contains("\nstatus: open\n"), "{reopened}");
    assert!(
        reopened.ends_with("## Earlier answer\n\nWe decided: narrow.\n"),
        "{reopened}"
    );
    assert!(on_map_branch(&map, &format!("{folder}/map.md")).contains("## Decisions so far\n\nNone.\n"));
    assert_eq!(
        git(worktree, &["log", "-1", "--format=%s"]),
        "docs: Plugin API shape is open again"
    );
}

/// A Map that resolved a grilling, a research and a prototype Decision and is handing off: the
/// research Decision wrote its note, and the prototype's code moved to its Prototype branch.
async fn handing_off_with_every_kind(app: &Application, name: &str, loom_files: &[(&str, &str)]) -> (Map, Session) {
    let map = wayfinding_with(
        app,
        name,
        loom_files,
        json!([
            grilling("Plugin API shape", &[]),
            research("Which sandbox", &[]),
            prototype("Sandbox spike", &[]),
        ]),
    )
    .await;

    let sandbox = running(map.id, "Which sandbox").await;
    commit_file(
        sandbox.worktree_path.as_deref().unwrap(),
        "docs/efforts/research/which-sandbox.md",
        "# Which sandbox\n\nWasmtime [1].\n",
    );
    let sandbox_session = Session::find_or_fail(sandbox.session_id.unwrap()).await.unwrap();
    resolve(app, &sandbox_session, "Wasmtime").await;
    resolved(map.id, "Which sandbox").await;

    let (spike, spike_session) = start_decision(app, map.id, "Sandbox spike").await;
    commit_file(
        spike.worktree_path.as_deref().unwrap(),
        "prototype/sandbox.html",
        "<p>PROTOTYPE</p>\n",
    );
    resolve(app, &spike_session, "Fast enough").await;
    resolved(map.id, "Sandbox spike").await;

    let (_, api_session) = start_decision(app, map.id, "Plugin API shape").await;
    resolve_with(
        app,
        map.id,
        &api_session,
        "Plugin API shape",
        json!({ "fog_graduated": ["How plugins are distributed"] }),
    )
    .await;

    let session = handing_off(map.id).await;

    (Map::find_or_fail(map.id).await.unwrap(), session)
}

async fn approve_efforts(app: &Application, map: &Map, session: &Session, efforts: Value) -> Map {
    let submitted = call_tool(app, session, "submit_efforts", json!({ "efforts": efforts })).await;
    assert_eq!(submitted["isError"], false, "{submitted}");
    decide(app, &pending_efforts(map.id).await, json!({ "decision": "approve" })).await;

    settled(map.id).await
}

async fn effort_titled(map_id: i64, title: &str) -> Effort {
    Effort::first_where(Effort::map_id.eq(map_id) & Effort::title.eq(title))
        .await
        .unwrap()
        .expect("the handed-off Effort")
}

async fn first_session_of(effort_id: i64) -> Session {
    let session = eventually("the Effort's first Session", async || {
        Session::first_where(Session::effort_id.eq(effort_id)).await.unwrap()
    })
    .await;
    eventually("its first prompt", async || {
        (!transcript(session.id).await.is_empty()).then_some(())
    })
    .await;

    session
}

#[laravel::test]
async fn approving_the_efforts_merges_the_maps_documents_into_the_base_branch_and_then_creates_them(app: Application) {
    let (map, hand_off) = handing_off_with_every_kind(&app, "hand-over", &[]).await;
    let project = Project::find_or_fail(map.project_id).await.unwrap();
    let repository = Path::new(&project.path);
    let map_file = format!("docs/efforts/{}/map.md", map.slug);
    let prototype_branch = format!("prototype/{}-sandbox-spike", map.slug);
    assert!(
        git(repository, &["ls-tree", "-r", "--name-only", "main"])
            .lines()
            .all(|file| file != map_file)
    );

    let map = approve_efforts(
        &app,
        &map,
        &hand_off,
        json!([
            proposed(
                "Plugin loader",
                "full",
                &["Plugin API shape", "Which sandbox", "Sandbox spike"],
                &[]
            ),
            proposed("Manifest checks", "quick", &["Plugin API shape"], &[1]),
            proposed("Loader crash", "bug", &[], &[]),
        ]),
    )
    .await;

    assert_eq!(map.error, None);
    assert_eq!(map.state, map_state::DONE);
    assert!(
        git(repository, &["show", &format!("main:{map_file}")]).contains("\nstatus: done\n"),
        "the Local Tracker's Map merged reading Done"
    );
    for file in [map_file.as_str(), "docs/efforts/research/which-sandbox.md"] {
        assert!(
            git(repository, &["ls-tree", "-r", "--name-only", "main"])
                .lines()
                .any(|line| line == file),
            "{file} merged into the Base branch"
        );
    }
    assert!(
        !git(repository, &["ls-tree", "-r", "--name-only", "main"]).contains("prototype/sandbox.html"),
        "a Prototype never merges"
    );

    // An unblocked Effort starts at its Route's first Stage, forked from a Base with the documents.
    let loader = effort_titled(map.id, "Plugin loader").await;
    assert_eq!((loader.route.as_str(), loader.stage.as_str()), ("full", "grill"));
    assert!(!loader.blocked);
    assert!(Path::new(&loader.worktree_path).join(&map_file).exists());
    let grill = first_session_of(loader.id).await;
    assert_eq!(grill.kind, kind::GRILL);
    let prompt = transcript(grill.id).await[0].data["text"].as_str().unwrap().to_owned();
    assert!(
        prompt.starts_with("/loom:grill-with-docs Plugin loader\n\nBuild Plugin loader.\n\n"),
        "{prompt}"
    );
    for part in [
        "## The Map's Decisions this Effort rests on",
        "The Map \"Plugin system\" handed this Effort off",
        "### Plugin API shape\n\nKind: grilling\n\nPlugin API shape?\n\n**Answer**\n\nWe decided: narrow.",
        "### Which sandbox\n\nKind: research, its note at `docs/efforts/research/which-sandbox.md`\n\nWhich sandbox?\n\n**Answer**\n\nWe decided: Wasmtime.",
        &format!(
            "### Sandbox spike\n\nKind: prototype, its code on the local Prototype branch `{prototype_branch}`\n\nSandbox spike?\n\n**Answer**\n\nWe decided: Fast enough."
        ),
    ] {
        assert!(prompt.contains(part), "the first prompt lacks {part:?}:\n{prompt}");
    }

    let crash = effort_titled(map.id, "Loader crash").await;
    assert_eq!(crash.stage, "diagnose");
    let diagnose = first_session_of(crash.id).await;
    assert_eq!(diagnose.kind, kind::DIAGNOSE);
    let prompt = transcript(diagnose.id).await[0].data["text"]
        .as_str()
        .unwrap()
        .to_owned();
    assert!(
        prompt.starts_with("/loom:diagnosing-bugs Loader crash\n\nBuild Loader crash."),
        "{prompt}"
    );
    assert!(!prompt.contains("## The Map's Decisions"), "{prompt}");

    // A blocked Effort waits with no branch, Worktree or Session.
    let checks = effort_titled(map.id, "Manifest checks").await;
    assert!(checks.blocked);
    assert_eq!((checks.route.as_str(), checks.stage.as_str()), ("quick", "grill"));
    assert_eq!(checks.blockers(), vec![loader.id]);
    assert_eq!(git(repository, &["branch", "--list", &checks.branch]), "");
    assert!(!Path::new(&checks.worktree_path).exists());
    assert_eq!(
        Session::query()
            .filter(Session::effort_id.eq(checks.id))
            .count()
            .await
            .unwrap(),
        0
    );

    // The Map is done: its Sessions ended, its Worktree, branch and Prototype branches gone.
    assert_eq!(session_in_state(hand_off.id, state::ENDED).await.state, state::ENDED);
    assert_eq!(git(repository, &["branch", "--list", &map.branch]), "");
    assert_eq!(git(repository, &["branch", "--list", "prototype/*"]), "");
    assert!(!Path::new(&map.worktree_path).exists());
    assert_eq!(
        Draft::first_where(Draft::map_id.eq(map.id) & Draft::kind.eq("efforts"))
            .await
            .unwrap()
            .unwrap()
            .status,
        "approved"
    );

    app.get(format!("/maps/{}", map.id))
        .await
        .assert_inertia()
        .equals("map.state", map_state::DONE)
        .has_count("efforts", 3)
        .equals("efforts.0.title", "Plugin loader")
        .equals("efforts.0.stage", "grill")
        .equals("efforts.1.title", "Manifest checks")
        .equals("efforts.1.blocked", true);
    app.get(format!("/efforts/{}", loader.id))
        .await
        .assert_inertia()
        .equals("effort.map.id", map.id)
        .equals("effort.map.title", "Plugin system")
        .has_count("effort.map.decisions", 3)
        .equals("effort.map.decisions.0.title", "Plugin API shape")
        .equals("effort.map.decisions.0.gist", "Narrow")
        .equals("effort.blocked", false);
    app.get(format!("/efforts/{}", checks.id))
        .await
        .assert_inertia()
        .equals("effort.blocked", true)
        .equals("effort.blocked_by.0.title", "Plugin loader")
        .equals("effort.next", Value::Null)
        .equals("effort.map.decisions.0.title", "Plugin API shape");
    app.get(format!("/projects/{}", project.id))
        .await
        .assert_inertia()
        .equals("efforts.1.title", "Manifest checks")
        .equals("efforts.1.blocked", true);

    // Ending the done Map is refused, and leaves the Efforts it handed off alone.
    app.delete(format!("/maps/{}", map.id)).await;
    assert_eq!(Effort::find_or_fail(loader.id).await.unwrap().ended_at, None);
    assert_ne!(Session::find_or_fail(grill.id).await.unwrap().state, state::ENDED);
    assert!(Path::new(&loader.worktree_path).exists());
}

#[laravel::test]
async fn the_efforts_a_map_hands_off_and_their_sessions_are_the_maps_users(app: Application) {
    let (map, hand_off) = handed_off(&app, "hand-over-owner").await;
    let ada = create!(User::factory() { name: "Ada" }).await.unwrap();
    update!(Map::query().filter(Map::id.eq(map.id)) { user_id: ada.id })
        .await
        .unwrap();

    approve_efforts(
        &app,
        &map,
        &hand_off,
        json!([
            proposed("Plugin loader", "quick", &["Plugin API shape"], &[]),
            proposed("Manifest checks", "quick", &["Plugin manifest"], &[1]),
        ]),
    )
    .await;

    let loader = effort_titled(map.id, "Plugin loader").await;
    let checks = effort_titled(map.id, "Manifest checks").await;
    assert_eq!((loader.user_id, checks.user_id), (ada.id, ada.id));
    assert_eq!(first_session_of(loader.id).await.user_id, ada.id);
}

#[laravel::test]
async fn a_failing_merge_gate_merges_nothing_and_creates_no_efforts(app: Application) {
    let (map, hand_off) = handing_off_with_every_kind(
        &app,
        "hand-over-gate",
        &[(
            "gates/final.yaml",
            "when: merge\nrun: git rev-parse --verify no-such-ref\n",
        )],
    )
    .await;
    let project = Project::find_or_fail(map.project_id).await.unwrap();
    let main_before = git(Path::new(&project.path), &["rev-parse", "main"]);

    let map = approve_efforts(
        &app,
        &map,
        &hand_off,
        json!([proposed("Plugin loader", "quick", &["Plugin API shape"], &[])]),
    )
    .await;

    let error = map.error.clone().expect("the failed merge");
    assert!(error.contains("The Gate `final` did not pass"), "{error}");
    assert_eq!(map.state, map_state::HANDING_OFF);
    assert!(
        on_map_branch(&map, &format!("docs/efforts/{}/map.md", map.slug)).contains("\nstatus: handing_off\n"),
        "the Local Tracker's Map still says it hands off"
    );
    assert_eq!(git(Path::new(&project.path), &["rev-parse", "main"]), main_before);
    assert_eq!(Effort::query().count().await.unwrap(), 0);
    assert_eq!(
        pending_efforts(map.id).await.payload["efforts"][0]["title"],
        "Plugin loader"
    );
    assert!(Path::new(&map.worktree_path).exists());
    assert_ne!(git(Path::new(&project.path), &["branch", "--list", "prototype/*"]), "");
}

#[laravel::test]
async fn a_map_that_hands_off_no_efforts_is_done_with_its_documents_merged(app: Application) {
    let (map, hand_off) = handed_off(&app, "hand-over-none").await;
    let project = Project::find_or_fail(map.project_id).await.unwrap();

    let map = approve_efforts(&app, &map, &hand_off, json!([])).await;

    assert_eq!(map.error, None);
    assert_eq!(map.state, map_state::DONE);
    assert_eq!(Effort::query().count().await.unwrap(), 0);
    assert!(
        git(Path::new(&project.path), &["ls-tree", "-r", "--name-only", "main"])
            .contains(&format!("docs/efforts/{}/map.md", map.slug))
    );
    assert!(!Path::new(&map.worktree_path).exists());
}

#[laravel::test]
async fn a_folder_projects_map_hands_its_documents_off_into_the_folder(app: Application) {
    let folder = plain_folder("hand-over-folder");
    let project = register(&app, &folder).await;
    eventually("the first Snapshot", async || {
        Project::find_or_fail(project.id)
            .await
            .unwrap()
            .snapshot_state
            .filter(|state| state == "done")
    })
    .await;
    let map = post_map(&app, &project).await;
    let chart = chart_session(map.id).await;
    session_in_state(chart.id, state::IDLE).await;
    let mut chart_with = charted("Loom loads plugins.");
    chart_with["fog"] = json!([]);
    chart_with["decisions"] = json!([grilling("Plugin API shape", &[])]);
    call_tool(&app, &chart, "submit_map", chart_with).await;
    decide(&app, &pending_draft(map.id).await, json!({ "decision": "approve" })).await;

    let (decision, session) = start_decision(&app, map.id, "Plugin API shape").await;
    commit_file(
        decision.worktree_path.as_deref().unwrap(),
        "GLOSSARY.md",
        "**Plugin**:\nCode a user adds to Loom.\n",
    );
    resolve(&app, &session, "Narrow").await;
    let hand_off = handing_off(map.id).await;

    let map = approve_efforts(
        &app,
        &map,
        &hand_off,
        json!([proposed("Plugin loader", "quick", &["Plugin API shape"], &[])]),
    )
    .await;

    assert_eq!(map.error, None);
    assert_eq!(map.state, map_state::DONE);
    assert_eq!(
        std::fs::read_to_string(folder.join("GLOSSARY.md")).unwrap(),
        "**Plugin**:\nCode a user adds to Loom.\n",
        "the Map's documents landed in the folder"
    );
    assert!(!folder.join(".git").exists());

    let loader = effort_titled(map.id, "Plugin loader").await;
    assert!(Path::new(&loader.worktree_path).join("GLOSSARY.md").exists());
    first_session_of(loader.id).await;
}

async fn effort_settled(effort_id: i64) -> Effort {
    eventually("Loom to finish its step on the Effort", async || {
        Effort::find(effort_id)
            .await
            .unwrap()
            .filter(|effort| effort.busy.is_none())
    })
    .await
}

async fn sessions_of_effort(effort_id: i64) -> u64 {
    Session::query()
        .filter(Session::effort_id.eq(effort_id))
        .count()
        .await
        .unwrap()
}

/// A Map that handed off "Plugin loader", which starts, "Manifest checks", which waits on it, and
/// "Plugin docs", which waits on both.
async fn with_blocked_efforts(app: &Application, name: &str) -> (Map, Effort, Effort, Effort) {
    let (map, hand_off) = handed_off(app, name).await;
    let map = approve_efforts(
        app,
        &map,
        &hand_off,
        json!([
            proposed("Plugin loader", "quick", &["Plugin API shape"], &[]),
            proposed("Manifest checks", "full", &["Plugin manifest"], &[1]),
            proposed("Plugin docs", "quick", &[], &[1, 2]),
        ]),
    )
    .await;
    assert_eq!(map.error, None);

    let loader = effort_titled(map.id, "Plugin loader").await;
    first_session_of(loader.id).await;
    let checks = effort_titled(map.id, "Manifest checks").await;
    let docs = effort_titled(map.id, "Plugin docs").await;

    (map, loader, checks, docs)
}

#[laravel::test]
async fn a_blocked_effort_becomes_startable_once_its_blocker_merges_and_starts_from_the_base_branch_as_it_is_then(
    app: Application,
) {
    let (map, loader, checks, _) = with_blocked_efforts(&app, "blocked-merge").await;
    let project = Project::find_or_fail(map.project_id).await.unwrap();
    let repository = Path::new(&project.path);

    app.get(format!("/efforts/{}", checks.id))
        .await
        .assert_inertia()
        .equals("effort.blocked", true)
        .equals("effort.startable", false);

    // Refused while its blocker is still open.
    app.post(format!("/efforts/{}/start", checks.id))
        .await
        .assert_redirect();
    let refused = effort_settled(checks.id).await;
    assert!(refused.blocked);
    assert_eq!(git(repository, &["branch", "--list", &checks.branch]), "");
    assert_eq!(sessions_of_effort(checks.id).await, 0);

    // Its blocker merges.
    commit_file(&loader.worktree_path, "loader.txt", "Loads plugins.\n");
    update!(Effort::query().filter(Effort::id.eq(loader.id)) {
        stage: "merge",
        pr_title: "Load plugins",
        pr_body: "Loads plugins.",
    })
    .await
    .unwrap();
    app.post(format!("/efforts/{}/merge", loader.id))
        .await
        .assert_redirect();
    let merged = effort_settled(loader.id).await;
    assert_eq!(merged.error, None);
    assert_eq!(merged.stage, "done");

    // Startable now, but Loom doesn't start it by itself.
    let waiting = Effort::find_or_fail(checks.id).await.unwrap();
    assert!(waiting.blocked);
    assert_eq!(git(repository, &["branch", "--list", &checks.branch]), "");
    assert_eq!(sessions_of_effort(checks.id).await, 0);
    app.get(format!("/efforts/{}", checks.id))
        .await
        .assert_inertia()
        .equals("effort.blocked", true)
        .equals("effort.startable", true)
        .equals("effort.notices", json!([]));
    app.get(format!("/projects/{}", project.id))
        .await
        .assert_inertia()
        .equals("efforts.0.title", "Plugin docs")
        .equals("efforts.0.needs_you", false)
        .equals("efforts.1.title", "Manifest checks")
        .equals("efforts.1.needs_you", true);

    app.post(format!("/efforts/{}/start", checks.id))
        .await
        .assert_redirect();
    let started = effort_settled(checks.id).await;

    assert_eq!(started.error, None);
    assert!(!started.blocked);
    assert_eq!((started.route.as_str(), started.stage.as_str()), ("full", "grill"));
    assert_eq!(
        git(repository, &["rev-parse", &started.branch]),
        git(repository, &["rev-parse", "main"]),
        "cut from the Base branch as it is now"
    );
    assert!(Path::new(&started.worktree_path).join("loader.txt").exists());
    let grill = first_session_of(checks.id).await;
    assert_eq!(grill.kind, kind::GRILL);
    let prompt = transcript(grill.id).await[0].data["text"].as_str().unwrap().to_owned();
    assert!(
        prompt.starts_with("/loom:grill-with-docs Manifest checks\n\nBuild Manifest checks.\n\n"),
        "{prompt}"
    );
    assert!(prompt.contains("### Plugin manifest\n\nKind: grilling"), "{prompt}");
    app.get(format!("/efforts/{}", checks.id))
        .await
        .assert_inertia()
        .equals("effort.blocked", false)
        .equals("effort.startable", false)
        .equals("effort.next.stage", "spec");

    // Started once only.
    app.post(format!("/efforts/{}/start", checks.id))
        .await
        .assert_redirect();
    assert_eq!(sessions_of_effort(checks.id).await, 1);
}

#[laravel::test]
async fn ending_a_blocker_makes_the_effort_it_blocked_startable_and_says_so_on_it(app: Application) {
    let (_, loader, checks, docs) = with_blocked_efforts(&app, "blocked-end").await;

    app.delete(format!("/efforts/{}", loader.id)).await.assert_redirect();
    assert!(effort_settled(loader.id).await.ended_at.is_some());

    // Its last open blocker gone, "Manifest checks" is startable, but not started.
    let waiting = Effort::find_or_fail(checks.id).await.unwrap();
    assert!(waiting.blocked);
    assert_eq!(sessions_of_effort(checks.id).await, 0);
    let ended_line = "\"Plugin loader\", which this Effort waited on, was ended without merging.";
    app.get(format!("/efforts/{}", checks.id))
        .await
        .assert_inertia()
        .equals("effort.startable", true)
        .equals("effort.notices", json!([ended_line]));

    // "Plugin docs" still waits on "Manifest checks", which hasn't merged.
    app.get(format!("/efforts/{}", docs.id))
        .await
        .assert_inertia()
        .equals("effort.startable", false)
        .equals("effort.notices", json!([ended_line]));
    app.post(format!("/efforts/{}/start", docs.id)).await.assert_redirect();
    assert!(effort_settled(docs.id).await.blocked);
    assert_eq!(sessions_of_effort(docs.id).await, 0);

    app.post(format!("/efforts/{}/start", checks.id))
        .await
        .assert_redirect();
    let started = effort_settled(checks.id).await;
    assert_eq!(started.error, None);
    assert!(!started.blocked);
    first_session_of(checks.id).await;

    // The line stays once it has started.
    app.get(format!("/efforts/{}", checks.id))
        .await
        .assert_inertia()
        .equals("effort.notices", json!([ended_line]));
}

#[laravel::test]
async fn dismissing_a_maps_error_clears_it_for_good(app: Application) {
    let map = start_map(&app, "dismiss-error", &[]).await;
    update!(Map::query().filter(Map::id.eq(map.id)) { error: "Merging failed: conflict" })
        .await
        .unwrap();

    app.delete(format!("/maps/{}/error", map.id)).await.assert_redirect();

    let dismissed = Map::find_or_fail(map.id).await.unwrap();
    assert_eq!(dismissed.error, None);
    assert_eq!(dismissed.busy, None);
}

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

async fn map_of(user: &User, project: &Project, title: &str, slug: &str) -> Map {
    create!(Map {
        user_id: user.id,
        project_id: project.id,
        title: title,
        idea: "",
        slug: slug,
        branch: (format!("loom/map-{slug}")),
        worktree_path: "",
        state: map_state::WAYFINDING,
        fog: (json!([])),
        out_of_scope: (json!([])),
    })
    .await
    .unwrap()
}

#[laravel::test(app = served)]
async fn map_lists_carry_only_the_users_own_maps(app: Application) {
    let ada = user("Ada").await;
    let grace = user("Grace").await;
    let project = create!(Project {
        name: "widgets",
        path: "C:/widgets"
    })
    .await
    .unwrap();
    map_of(&ada, &project, "Ada's map", "ada").await;
    map_of(&grace, &project, "Grace's map", "grace").await;

    app.get(format!("/projects/{}", project.id))
        .acting_as(&ada)
        .await
        .assert_inertia()
        .has_count("maps", 1)
        .equals("maps.0.title", "Ada's map");
}

#[laravel::test(app = served)]
async fn another_users_map_is_not_found_on_show_and_on_every_action(app: Application) {
    let ada = user("Ada").await;
    let grace = user("Grace").await;
    let project = create!(Project {
        name: "widgets",
        path: "C:/widgets"
    })
    .await
    .unwrap();
    let theirs = map_of(&grace, &project, "Grace's map", "grace").await;
    update!(Map::query().filter(Map::id.eq(theirs.id)) { error: "Push failed" })
        .await
        .unwrap();
    let session = create!(Session {
        user_id: grace.id,
        project_id: project.id,
        map_id: theirs.id,
        kind: kind::CHART,
        title: "Chart",
        cwd: "C:/widgets",
        claude_session_id: (laravel::str::uuid().to_string()),
        mcp_token: (laravel::str::random(16)),
        state: state::NEEDS_YOU,
        permission_mode: "default",
    })
    .await
    .unwrap();
    let draft = create!(Draft {
        map_id: theirs.id,
        session_id: session.id,
        kind: "map",
        status: "pending",
        payload: (json!({})),
    })
    .await
    .unwrap();
    let open = create!(Decision {
        map_id: theirs.id,
        position: 1,
        title: "Which store",
        question: "Where do plugins live?",
        kind: decision_kind::GRILLING,
        hitl: true,
        blocked_by: (json!([])),
        state: decision_state::OPEN,
    })
    .await
    .unwrap();
    let resolved = create!(Decision {
        map_id: theirs.id,
        position: 2,
        title: "Which format",
        question: "How are plugins written?",
        kind: decision_kind::GRILLING,
        hitl: true,
        blocked_by: (json!([])),
        state: decision_state::RESOLVED,
        answer: "WebAssembly",
    })
    .await
    .unwrap();
    let map = format!("/maps/{}", theirs.id);

    app.get(&map).acting_as(&ada).await.assert_not_found();
    app.delete(format!("{map}/error"))
        .acting_as(&ada)
        .await
        .assert_not_found();
    app.post(format!("/decisions/{}/start", open.id))
        .acting_as(&ada)
        .await
        .assert_not_found();
    app.post(format!("/decisions/{}/reopen", resolved.id))
        .acting_as(&ada)
        .await
        .assert_not_found();
    app.put(format!("/drafts/{}", draft.id))
        .acting_as(&ada)
        .json(json!({ "decision": "reject", "feedback": "Mine now" }))
        .await
        .assert_not_found();
    app.delete(&map).acting_as(&ada).await.assert_not_found();

    let kept = Map::find_or_fail(theirs.id).await.unwrap();
    assert_eq!(kept.error.as_deref(), Some("Push failed"));
    assert_eq!(kept.ended_at, None);
    assert_eq!(Draft::find_or_fail(draft.id).await.unwrap().status, "pending");
    assert_eq!(
        Decision::find_or_fail(open.id).await.unwrap().state,
        decision_state::OPEN
    );
    assert_eq!(
        Decision::find_or_fail(resolved.id).await.unwrap().state,
        decision_state::RESOLVED
    );
}

#[laravel::test(app = served)]
async fn a_served_user_drives_their_own_map(app: Application) {
    let ada = user("Ada").await;
    let path = repository("own-map");
    app.post("/projects")
        .acting_as(&ada)
        .json(json!({ "path": path.display().to_string() }))
        .await
        .assert_redirect();
    let project = Project::query().first().await.unwrap().expect("a Project");

    app.post(format!("/projects/{}/maps", project.id))
        .acting_as(&ada)
        .json(json!({ "title": "Plugin system", "idea": "Let users extend Loom." }))
        .await
        .assert_redirect();
    let map = Map::query().first().await.unwrap().expect("a Map");
    let chart = session_in_state(chart_session(map.id).await.id, state::IDLE).await;

    app.get(format!("/maps/{}", map.id))
        .acting_as(&ada)
        .await
        .assert_inertia()
        .component("Maps/Show")
        .equals("map.title", "Plugin system");
    app.get(format!("/sessions/{}", chart.id))
        .acting_as(&ada)
        .await
        .assert_ok();

    app.delete(format!("/maps/{}", map.id))
        .acting_as(&ada)
        .await
        .assert_redirect();
    assert!(settled(map.id).await.ended_at.is_some());
}

/// Each command the fake GitHub logged as changing it, as its first two words and the token it ran with.
fn github_ran_with(checkout: &Path) -> Vec<(String, Value)> {
    let github: Value =
        serde_json::from_str(&std::fs::read_to_string(checkout.join(".git/fake-github.json")).unwrap()).unwrap();

    github["log"]
        .as_array()
        .cloned()
        .unwrap_or_default()
        .iter()
        .map(|logged| {
            let args = logged["args"].as_array().unwrap();
            let command = format!("{} {}", args[0].as_str().unwrap(), args[1].as_str().unwrap());

            (command, logged["token"].clone())
        })
        .collect()
}

#[laravel::test]
async fn a_maps_documents_go_out_and_merge_with_its_users_token(app: Application) {
    let (map, hand_off) = handed_off(&app, "hand-over-token").await;
    let ada = create!(User::factory() { name: "Ada", email: "ada@example.com" })
        .await
        .unwrap();
    update!(User::query().filter(User::id.eq(ada.id)) { github_token: Some("ghp_ada") })
        .await
        .unwrap();
    update!(Map::query().filter(Map::id.eq(map.id)) { user_id: ada.id })
        .await
        .unwrap();

    // Put the Project on (fake) GitHub, so the Map's documents merge through a pull request, whose
    // pushes land in a bare repository beside it and note the token git ran with.
    let project = Project::find_or_fail(map.project_id).await.unwrap();
    let checkout = Path::new(&project.path);
    let origin = checkout.with_extension("origin.git");
    git(
        checkout,
        &["init", "-q", "--bare", "-b", "main", &origin.display().to_string()],
    );
    let github = "git@github.com:acme/widgets.git";
    git(checkout, &["remote", "add", "origin", github]);
    git(
        checkout,
        &["config", &format!("url.{}.pushInsteadOf", origin.display()), github],
    );
    git(checkout, &["config", "core.sshCommand", "false"]);
    git(checkout, &["push", "-q", "origin", "main"]);
    std::fs::write(
        checkout.join(".git/fake-github.json"),
        json!({ "issues": [], "labels": [], "pulls": [] }).to_string(),
    )
    .unwrap();
    std::fs::write(
        checkout.join(".git/hooks/pre-push"),
        "#!/bin/sh\necho \"token=${GH_TOKEN:-none}\" >> \"$(git rev-parse --git-common-dir)/pushes.log\"\n",
    )
    .unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(
            checkout.join(".git/hooks/pre-push"),
            std::fs::Permissions::from_mode(0o755),
        )
        .unwrap();
    }

    let map = approve_efforts(&app, &map, &hand_off, json!([])).await;

    assert_eq!(map.error, None);
    assert_eq!(map.state, map_state::DONE);
    assert!(
        git(&origin, &["ls-tree", "-r", "--name-only", "main"]).contains(&format!("docs/efforts/{}/map.md", map.slug))
    );
    assert_eq!(
        github_ran_with(checkout),
        [
            ("pr create".to_owned(), json!("ghp_ada")),
            ("pr merge".to_owned(), json!("ghp_ada")),
        ]
    );
    let pushes = std::fs::read_to_string(checkout.join(".git/pushes.log")).unwrap();
    let loom_pushes: Vec<&str> = pushes.lines().skip(1).collect();
    assert!(!loom_pushes.is_empty());
    assert!(loom_pushes.iter().all(|push| *push == "token=ghp_ada"), "{pushes}");
}
