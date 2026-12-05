mod support;

use std::path::{Path, PathBuf};

use app::models::session::{kind, state};
use app::models::{Draft, Effort, GateRun, Project, Retro, Session, Ticket};
use app::sessions::SessionHub;
use laravel::model::{create, update};
use laravel::testing::prelude::*;
use serde_json::Value;
use support::{eventually, git, repository, session_in_state, transcript};

/// Loom's own repository, as its package names it.
const LOOM_REPOSITORY: &str = env!("CARGO_PKG_REPOSITORY");

/// A repository on (fake) GitHub at `origin`, with these issues, and these `.loom` files.
fn on_github(name: &str, origin: &str, issues: Value, loom_files: &[(&str, &str)]) -> PathBuf {
    let repository = repository(name);

    git(&repository, &["remote", "add", "origin", origin]);
    std::fs::write(
        repository.join(".git/fake-github.json"),
        json!({ "issues": issues, "labels": [] }).to_string(),
    )
    .unwrap();
    write_loom_files(&repository, loom_files);

    repository
}

fn write_loom_files(repository: &Path, loom_files: &[(&str, &str)]) {
    for (file, contents) in loom_files {
        let path = repository.join(".loom").join(file);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, contents).unwrap();
    }
}

fn issue(number: i64, title: &str) -> Value {
    json!({ "number": number, "title": title, "body": "", "labels": [], "comments": [], "state": "open" })
}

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

/// Registers Loom's own repository as a Project, with these open Issues.
async fn register_loom(app: &Application, issues: Value) -> Project {
    let repository = on_github("loom-itself", &format!("{LOOM_REPOSITORY}.git"), issues, &[]);

    register(app, &repository).await
}

/// Starts a Full Effort in the Project with this idea, and waits for its Grill's first turn.
async fn start_effort(app: &Application, project: &Project, idea: &str) -> (Effort, Session) {
    app.post(format!("/projects/{}/efforts", project.id))
        .json(json!({ "title": "Add a greeting", "idea": idea, "route": "full" }))
        .await
        .assert_redirect();

    let effort = Effort::query()
        .order_by(Effort::id.desc())
        .first()
        .await
        .unwrap()
        .expect("an Effort");
    let grill = eventually("the Grill Session", async || {
        Session::first_where(Session::effort_id.eq(effort.id) & Session::kind.eq(kind::GRILL))
            .await
            .unwrap()
    })
    .await;

    (effort, grill)
}

/// Starts a Retro on the Effort from its page, and returns it once its Session's first turn is over.
async fn start_retro(app: &Application, effort: &Effort) -> (Retro, Session) {
    let before = Retro::query().count().await.unwrap();
    let response = app.post(format!("/efforts/{}/retros", effort.id)).await;
    let retro = Retro::query()
        .order_by(Retro::id.desc())
        .first()
        .await
        .unwrap()
        .expect("a Retro");

    assert_eq!(Retro::query().count().await.unwrap(), before + 1);
    response.assert_redirect_to(format!("/sessions/{}", retro.session_id));

    let session = session_in_state(retro.session_id, state::IDLE).await;

    (retro, session)
}

async fn prompt_of(session: &Session) -> String {
    transcript(session.id)
        .await
        .into_iter()
        .find(|event| event.kind == "user")
        .expect("a prompt")
        .data["text"]
        .as_str()
        .unwrap()
        .to_owned()
}

/// The evidence file the prompt points at: the one Markdown path it names in backticks.
fn evidence_of(prompt: &str) -> PathBuf {
    let path = prompt
        .split('`')
        .find(|part| part.ends_with(".md") && Path::new(part).is_absolute())
        .unwrap_or_else(|| panic!("no evidence file in {prompt}"));

    PathBuf::from(path)
}

/// The Effort's page props.
async fn effort_page(app: &Application, effort: &Effort) -> Value {
    let response = app.get(format!("/efforts/{}", effort.id)).await;
    response.assert_ok();

    serde_json::to_value(&response.assert_inertia().page().props).unwrap()
}

#[laravel::test]
async fn a_retro_on_an_effort_reads_its_evidence_in_the_projects_folder(app: Application) {
    let repository = on_github(
        "retro-effort",
        "https://github.com/acme/widgets.git",
        json!([issue(1, "Export fails"), issue(2, "Dark mode")]),
        &[("config.yaml", "base_branch: main\nmerge_via: local\n")],
    );
    let project = register(&app, &repository).await;
    register_loom(&app, json!([issue(9, "Loom forgets the model")])).await;
    let (effort, grill) = start_effort(&app, &project, "Say hello to the user.").await;
    session_in_state(grill.id, state::IDLE).await;

    let hub = laravel::resolve::<SessionHub>().await.unwrap();
    hub.notice(grill.id, "Claude Code is retrying after an API error.", "warning")
        .await
        .unwrap();
    for (name, status, output) in [
        ("lint", "failed", "src/greeting.rs: unused variable `name`"),
        ("test", "passed", "all 12 tests passed"),
    ] {
        create!(GateRun {
            effort_id: effort.id,
            trigger: "merge",
            name: name,
            command: format!("cargo {name}"),
            status: status,
            exit_code: i64::from(status == "failed"),
            output: output,
        })
        .await
        .unwrap();
    }
    update!(Effort::query().filter(Effort::id.eq(effort.id)) {
        review: json!({
            "summary": "One finding.",
            "findings": [{
                "axis": "standards",
                "severity": "important",
                "title": "The greeting ignores the locale",
                "detail": "It always says hello in English.",
                "file": "src/greeting.rs",
            }],
        }),
    })
    .await
    .unwrap();
    create!(Draft {
        effort_id: effort.id,
        session_id: grill.id,
        kind: "spec",
        status: "changes_requested",
        payload: (json!({ "title": "Greeting", "body": "Say hello." })),
        feedback: "Name the language the greeting is in.",
    })
    .await
    .unwrap();
    create!(Ticket {
        effort_id: effort.id,
        position: 1,
        title: "Greet in French",
        what_to_build: "Say bonjour.",
        acceptance_criteria: (json!(["It says bonjour"])),
        blocked_by: (json!([])),
        state: "stuck",
    })
    .await
    .unwrap();

    let (retro, session) = start_retro(&app, &effort).await;

    assert_eq!(retro.effort_id, Some(effort.id));
    assert_eq!(retro.filed, 0);
    assert_eq!(session.kind, kind::RETRO);
    assert_eq!(session.project_id, Some(project.id));
    assert_eq!(session.effort_id, None);
    assert_eq!(session.cwd, project.path);
    assert_eq!(session.permission_mode, "plan");

    let prompt = prompt_of(&session).await;
    assert!(prompt.starts_with("/loom:retro"), "{prompt}");
    assert!(prompt.contains("`project`"), "{prompt}");
    assert!(prompt.contains("#1 Export fails"), "{prompt}");
    assert!(prompt.contains("#2 Dark mode"), "{prompt}");
    assert!(prompt.contains("`loom`"), "{prompt}");
    assert!(prompt.contains("#9 Loom forgets the model"), "{prompt}");

    let evidence_path = evidence_of(&prompt);
    assert!(!evidence_path.starts_with(&project.path), "{}", evidence_path.display());
    let evidence = std::fs::read_to_string(&evidence_path).unwrap();
    for expected in [
        "Say hello to the user.",
        "echo: ",
        "Claude Code is retrying after an API error.",
        "src/greeting.rs: unused variable `name`",
        "The greeting ignores the locale",
        "It always says hello in English.",
        "Name the language the greeting is in.",
        "Greet in French",
    ] {
        assert!(evidence.contains(expected), "{expected:?} is missing from:\n{evidence}");
    }
    assert!(!evidence.contains("all 12 tests passed"), "{evidence}");

    app.get(format!("/sessions/{}", session.id))
        .await
        .assert_inertia()
        .equals("retro.id", retro.id)
        .equals("retro.effort.id", effort.id);
}

#[laravel::test]
async fn several_retros_on_one_effort_are_all_listed_on_its_page(app: Application) {
    let repository = on_github("retro-listed", "https://github.com/acme/widgets.git", json!([]), &[]);
    let project = register(&app, &repository).await;
    let (effort, grill) = start_effort(&app, &project, "Say hello to the user.").await;
    session_in_state(grill.id, state::IDLE).await;

    let (first, _) = start_retro(&app, &effort).await;
    let (second, _) = start_retro(&app, &effort).await;
    update!(Retro::query().filter(Retro::id.eq(first.id)) { filed: 3_i64 })
        .await
        .unwrap();

    let page = effort_page(&app, &effort).await;
    assert_eq!(page["can_retro"], true);

    let retros = page["retros"].as_array().unwrap();
    assert_eq!(retros.len(), 2);
    assert_eq!(retros[0]["id"], second.id);
    assert_eq!(retros[0]["session_id"], second.session_id);
    assert_eq!(retros[0]["filed"], 0);
    assert_eq!(retros[1]["id"], first.id);
    assert_eq!(retros[1]["filed"], 3);
    assert!(retros[1]["created_at"].is_string());
}

#[laravel::test]
async fn a_project_whose_tracker_isnt_github_offers_only_the_loom_target(app: Application) {
    let project = register(&app, &repository("retro-local")).await;
    let (effort, grill) = start_effort(&app, &project, "Say hello to the user.").await;
    session_in_state(grill.id, state::IDLE).await;

    // With neither target, there is nothing a Retro could file.
    assert_eq!(effort_page(&app, &effort).await["can_retro"], false);
    let response = app
        .post(format!("/efforts/{}/retros", effort.id))
        .header("Referer", format!("/efforts/{}", effort.id))
        .follow_redirects()
        .await;
    response.assert_ok();
    assert!(
        response.assert_inertia().page().flash["error"]
            .as_str()
            .unwrap()
            .contains("GitHub"),
    );
    assert_eq!(Retro::query().count().await.unwrap(), 0);

    register_loom(&app, json!([issue(9, "Loom forgets the model")])).await;
    assert_eq!(effort_page(&app, &effort).await["can_retro"], true);

    let (_, session) = start_retro(&app, &effort).await;
    let prompt = prompt_of(&session).await;

    assert!(prompt.contains("`loom`"), "{prompt}");
    assert!(prompt.contains("#9 Loom forgets the model"), "{prompt}");
    assert!(!prompt.contains("`project`"), "{prompt}");
}

#[laravel::test]
async fn a_projects_override_of_the_retro_stage_is_honoured(app: Application) {
    let repository = on_github(
        "retro-override",
        "https://github.com/acme/widgets.git",
        json!([]),
        &[(
            "config.yaml",
            "base_branch: main\nmerge_via: local\nstages:\n  retro:\n    skill: house:retro\n    model: sonnet\n    reasoning_level: low\n",
        )],
    );
    let project = register(&app, &repository).await;
    let (effort, grill) = start_effort(&app, &project, "Say hello to the user.").await;
    session_in_state(grill.id, state::IDLE).await;

    let (_, session) = start_retro(&app, &effort).await;

    assert!(prompt_of(&session).await.starts_with("/house:retro"));
    assert_eq!(session.model.as_deref(), Some("sonnet"));
    assert_eq!(session.reasoning_level.as_deref(), Some("low"));
    assert_eq!(session.permission_mode, "plan");
}

#[laravel::test]
async fn a_retro_starts_on_a_working_merged_or_ended_effort_without_disturbing_its_sessions(app: Application) {
    let repository = on_github("retro-states", "https://github.com/acme/widgets.git", json!([]), &[]);
    let project = register(&app, &repository).await;

    // Working: its Grill's turn is still running.
    let (working, grill) = start_effort(&app, &project, "hang forever").await;
    session_in_state(grill.id, state::WORKING).await;
    start_retro(&app, &working).await;
    assert_eq!(Session::find_or_fail(grill.id).await.unwrap().state, state::WORKING);
    assert_eq!(
        Session::query()
            .filter(Session::effort_id.eq(working.id))
            .count()
            .await
            .unwrap(),
        1
    );

    // Merged.
    let (merged, grill) = start_effort(&app, &project, "Say hello to the user.").await;
    session_in_state(grill.id, state::IDLE).await;
    update!(Effort::query().filter(Effort::id.eq(merged.id)) { stage: "done" })
        .await
        .unwrap();
    assert_eq!(effort_page(&app, &merged).await["can_retro"], true);
    start_retro(&app, &merged).await;
    assert_eq!(Session::find_or_fail(grill.id).await.unwrap().state, state::IDLE);

    // Ended.
    let (ended, grill) = start_effort(&app, &project, "Say hello to the user.").await;
    session_in_state(grill.id, state::IDLE).await;
    app.delete(format!("/efforts/{}", ended.id)).await.assert_redirect();
    eventually("the Effort to end", async || {
        Effort::find(ended.id)
            .await
            .unwrap()
            .filter(|effort| effort.ended_at.is_some())
    })
    .await;
    start_retro(&app, &ended).await;
    assert_eq!(Session::find_or_fail(grill.id).await.unwrap().state, state::ENDED);
}
