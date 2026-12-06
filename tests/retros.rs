mod support;

use std::path::{Path, PathBuf};

use app::models::draft::{kind as draft_kind, status as draft_status};
use app::models::session::{kind, state};
use app::models::{Draft, Effort, GateRun, Project, Retro, Session, Ticket, User};
use app::sessions::SessionHub;
use laravel::model::{create, update};
use laravel::testing::prelude::*;
use serde_json::Value;
use support::{call_tool, eventually, git, latest_session, repository, session_in_state, transcript};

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
    // A Spec the user sent back, which Claude Code reworked since, so it is superseded now.
    create!(Draft {
        effort_id: effort.id,
        session_id: grill.id,
        kind: "spec",
        status: "superseded",
        payload: (json!({ "title": "Greeting", "body": "Say hello." })),
        feedback: "Name the language the greeting is in.",
    })
    .await
    .unwrap();
    create!(Draft {
        effort_id: effort.id,
        session_id: grill.id,
        kind: "tickets",
        status: "changes_requested",
        payload: (json!({ "tickets": [] })),
        feedback: "Split the greeting from its translation.",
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
        "Split the greeting from its translation.",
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

    // Ending a Retro goes back to the Effort it looked back on.
    app.delete(format!("/sessions/{}", second.session_id))
        .await
        .assert_redirect_to(format!("/efforts/{}", effort.id));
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

/// What the fake GitHub holds for the repository now.
fn github(repository: &Path) -> Value {
    serde_json::from_str(&std::fs::read_to_string(repository.join(".git/fake-github.json")).unwrap()).unwrap()
}

fn proposed(title: &str, category: &str, target: &str) -> Value {
    json!({ "title": title, "body": format!("## What happened\n\n{title}."), "category": category, "target": target })
}

async fn pending_draft(session: &Session) -> Draft {
    Draft::first_where(Draft::session_id.eq(session.id) & Draft::status.eq(draft_status::PENDING))
        .await
        .unwrap()
        .expect("a pending Draft")
}

#[laravel::test]
async fn propose_issues_refuses_an_unknown_category_or_target_and_a_target_the_retro_cant_file_to(app: Application) {
    // The Project's Tracker isn't GitHub, so only Loom's own is a target.
    let project = register(&app, &repository("retro-refusals")).await;
    register_loom(&app, json!([])).await;
    let (effort, grill) = start_effort(&app, &project, "Say hello to the user.").await;
    session_in_state(grill.id, state::IDLE).await;
    let (_, session) = start_retro(&app, &effort).await;

    for (issue, complaint) in [
        (proposed("Lint misses unused names", "chore", "loom"), "category"),
        (proposed("Lint misses unused names", "bug", "elsewhere"), "target"),
        (proposed("Lint misses unused names", "bug", "project"), "project"),
    ] {
        let result = call_tool(&app, &session, "propose_issues", json!({ "issues": [issue] })).await;

        assert_eq!(result["isError"], true, "{result}");
        assert!(result.to_string().contains(complaint), "{result}");
    }
    assert_eq!(Draft::query().count().await.unwrap(), 0);

    // Finding nothing worth filing is an answer too.
    let result = call_tool(&app, &session, "propose_issues", json!({ "issues": [] })).await;
    assert_eq!(result["isError"], false, "{result}");

    let draft = pending_draft(&session).await;
    assert_eq!(draft.kind, draft_kind::PROPOSED_ISSUES);
    assert_eq!(draft.payload["issues"], json!([]));
}

#[laravel::test]
async fn approving_a_ticked_subset_files_exactly_those_issues_and_ends_the_retro(app: Application) {
    let repository = on_github(
        "retro-files",
        "https://github.com/acme/widgets.git",
        json!([issue(1, "Export fails")]),
        &[],
    );
    let project = register(&app, &repository).await;
    let loom = register_loom(&app, json!([issue(9, "Loom forgets the model")])).await;
    let (effort, grill) = start_effort(&app, &project, "Say hello to the user.").await;
    session_in_state(grill.id, state::IDLE).await;
    let (retro, session) = start_retro(&app, &effort).await;
    let needs_you_before = effort_page(&app, &effort).await["sidebar"]["needs_you"]
        .as_i64()
        .unwrap();

    let result = call_tool(
        &app,
        &session,
        "propose_issues",
        json!({ "issues": [
            proposed("AGENTS.md doesn't name the test command", "enhancement", "project"),
            proposed("The implement Skill forgets to run clippy", "bug", "loom"),
            proposed("Lint misses unused names", "enhancement", "project"),
        ] }),
    )
    .await;
    assert_eq!(result["isError"], false, "{result}");
    let draft = pending_draft(&session).await;

    // The Draft waits on the user.
    let page = effort_page(&app, &effort).await;
    assert_eq!(page["retros"][0]["needs_you"], true);
    assert_eq!(page["sidebar"]["needs_you"], needs_you_before + 1);
    app.get(format!("/sessions/{}", session.id))
        .await
        .assert_inertia()
        .equals("retro.needs_you", true)
        .equals("retro.drafts.0.id", draft.id);

    // A position the Draft doesn't have files nothing.
    app.put(format!("/drafts/{}", draft.id))
        .json(json!({ "decision": "approve", "ticked": [1, 4] }))
        .await
        .assert_redirect();
    assert_eq!(github(&repository)["issues"].as_array().unwrap().len(), 1);
    assert_eq!(pending_draft(&session).await.id, draft.id);

    app.put(format!("/drafts/{}", draft.id))
        .json(json!({ "decision": "approve", "ticked": [1, 2] }))
        .await
        .assert_redirect();

    let on_project = github(&repository)["issues"].as_array().unwrap().clone();
    assert_eq!(on_project.len(), 2);
    assert_eq!(on_project[1]["title"], "AGENTS.md doesn't name the test command");
    assert_eq!(on_project[1]["labels"], json!(["enhancement", "needs-triage"]));
    let body = on_project[1]["body"].as_str().unwrap();
    assert!(
        body.starts_with("## What happened\n\nAGENTS.md doesn't name the test command."),
        "{body}"
    );
    let origin = body.trim_end().lines().last().unwrap();
    assert!(
        origin.contains("Retro on the Effort \"Add a greeting\"") && origin.contains(&effort.slug),
        "{body}"
    );

    let on_loom = github(Path::new(&loom.path))["issues"].as_array().unwrap().clone();
    assert_eq!(on_loom.len(), 2);
    assert_eq!(on_loom[1]["title"], "The implement Skill forgets to run clippy");
    assert_eq!(on_loom[1]["labels"], json!(["bug", "needs-triage"]));
    assert!(on_loom[1]["body"].as_str().unwrap().trim_end().ends_with(origin));

    assert_eq!(Retro::find_or_fail(retro.id).await.unwrap().filed, 2);
    assert_eq!(
        Draft::find_or_fail(draft.id).await.unwrap().status,
        draft_status::APPROVED
    );
    session_in_state(session.id, state::ENDED).await;

    let page = effort_page(&app, &effort).await;
    assert_eq!(page["retros"][0]["filed"], 2);
    assert_eq!(page["retros"][0]["needs_you"], false);
}

#[laravel::test]
async fn requesting_changes_sends_the_feedback_to_the_retro_which_proposes_again(app: Application) {
    let repository = on_github("retro-reworks", "https://github.com/acme/widgets.git", json!([]), &[]);
    let project = register(&app, &repository).await;
    let (effort, grill) = start_effort(&app, &project, "Say hello to the user.").await;
    session_in_state(grill.id, state::IDLE).await;
    let (_, session) = start_retro(&app, &effort).await;

    call_tool(
        &app,
        &session,
        "propose_issues",
        json!({ "issues": [proposed("Lint misses unused names", "bug", "project")] }),
    )
    .await;
    let draft = pending_draft(&session).await;

    app.put(format!("/drafts/{}", draft.id))
        .json(json!({ "decision": "request_changes", "feedback": "It is an enhancement, not a bug." }))
        .await
        .assert_redirect();

    assert_eq!(
        Draft::find_or_fail(draft.id).await.unwrap().status,
        draft_status::CHANGES_REQUESTED
    );
    eventually("the feedback in the Retro's Transcript", async || {
        transcript(session.id).await.into_iter().find(|event| {
            event.kind == "user"
                && event.data["text"]
                    .as_str()
                    .is_some_and(|text| text.contains("It is an enhancement, not a bug."))
        })
    })
    .await;
    session_in_state(session.id, state::IDLE).await;

    let result = call_tool(
        &app,
        &session,
        "propose_issues",
        json!({ "issues": [proposed("Lint misses unused names", "enhancement", "project")] }),
    )
    .await;
    assert_eq!(result["isError"], false, "{result}");

    let reworked = pending_draft(&session).await;
    assert_ne!(reworked.id, draft.id);
    assert_eq!(reworked.payload["issues"][0]["category"], "enhancement");
    assert_eq!(github(&repository)["issues"], json!([]));
    assert_ne!(Session::find_or_fail(session.id).await.unwrap().state, state::ENDED);
}

/// Starts a Chat, in the Project if there is one, and waits for its first turn to begin.
async fn start_chat(app: &Application, project: Option<&Project>, prompt: &str) -> Session {
    app.post("/chats")
        .json(json!({ "prompt": prompt, "project_id": project.map(|project| project.id) }))
        .await
        .assert_redirect();

    latest_session().await
}

/// Starts a Retro on the Chat from its page, and returns it once its Session's first turn is over.
async fn start_chat_retro(app: &Application, chat: &Session) -> (Retro, Session) {
    let before = Retro::query().count().await.unwrap();
    let response = app.post(format!("/sessions/{}/retros", chat.id)).await;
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

/// The Chat's page props.
async fn chat_page(app: &Application, chat: &Session) -> Value {
    let response = app.get(format!("/sessions/{}", chat.id)).await;
    response.assert_ok();

    serde_json::to_value(&response.assert_inertia().page().props).unwrap()
}

#[laravel::test]
async fn a_retro_on_a_chat_reads_its_transcript_in_the_projects_folder(app: Application) {
    let repository = on_github(
        "retro-chat",
        "https://github.com/acme/widgets.git",
        json!([issue(1, "Export fails")]),
        &[],
    );
    let project = register(&app, &repository).await;
    register_loom(&app, json!([issue(9, "Loom forgets the model")])).await;
    let chat = start_chat(&app, Some(&project), "Why is the export slow?").await;
    session_in_state(chat.id, state::IDLE).await;

    assert_eq!(chat_page(&app, &chat).await["can_retro"], true);

    let (retro, session) = start_chat_retro(&app, &chat).await;

    assert_eq!(retro.chat_session_id, Some(chat.id));
    assert_eq!(retro.effort_id, None);
    assert_eq!(session.kind, kind::RETRO);
    assert_eq!(session.project_id, Some(project.id));
    assert_eq!(session.cwd, project.path);
    assert_eq!(session.permission_mode, "plan");

    let prompt = prompt_of(&session).await;
    assert!(prompt.starts_with("/loom:retro"), "{prompt}");
    assert!(prompt.contains("`project`"), "{prompt}");
    assert!(prompt.contains("#1 Export fails"), "{prompt}");
    assert!(prompt.contains("`loom`"), "{prompt}");
    assert!(prompt.contains("#9 Loom forgets the model"), "{prompt}");

    let evidence_path = evidence_of(&prompt);
    assert!(!evidence_path.starts_with(&project.path), "{}", evidence_path.display());
    let evidence = std::fs::read_to_string(&evidence_path).unwrap();
    for expected in ["Why is the export slow?", "echo: Why is the export slow?"] {
        assert!(evidence.contains(expected), "{expected:?} is missing from:\n{evidence}");
    }

    app.get(format!("/sessions/{}", session.id))
        .await
        .assert_inertia()
        .equals("retro.id", retro.id)
        .equals("retro.chat.id", chat.id)
        .equals("retro.effort", Value::Null);
}

#[laravel::test]
async fn a_retro_on_a_chat_with_no_project_files_only_to_loom_from_a_scratch_folder(app: Application) {
    let chat = start_chat(&app, None, "Why is the export slow?").await;
    session_in_state(chat.id, state::IDLE).await;

    // Without Loom's own Project, there is nowhere a Retro on it could file.
    assert_eq!(chat_page(&app, &chat).await["can_retro"], false);
    let response = app
        .post(format!("/sessions/{}/retros", chat.id))
        .header("Referer", format!("/sessions/{}", chat.id))
        .follow_redirects()
        .await;
    response.assert_ok();
    assert!(
        response.assert_inertia().page().flash["error"]
            .as_str()
            .unwrap()
            .contains("Loom's own Project"),
    );
    assert_eq!(Retro::query().count().await.unwrap(), 0);

    let loom = register_loom(&app, json!([issue(9, "Loom forgets the model")])).await;
    assert_eq!(chat_page(&app, &chat).await["can_retro"], true);

    let (retro, session) = start_chat_retro(&app, &chat).await;

    assert_eq!(retro.chat_session_id, Some(chat.id));
    assert_eq!(session.project_id, None);
    assert_ne!(session.cwd, chat.cwd);
    assert_ne!(session.cwd, loom.path);
    assert!(Path::new(&session.cwd).is_dir(), "{}", session.cwd);
    assert_eq!(std::fs::read_dir(&session.cwd).unwrap().count(), 0);

    let prompt = prompt_of(&session).await;
    assert!(prompt.starts_with("/loom:retro"), "{prompt}");
    assert!(prompt.contains("`loom`"), "{prompt}");
    assert!(prompt.contains("#9 Loom forgets the model"), "{prompt}");
    assert!(!prompt.contains("`project`"), "{prompt}");

    let evidence = std::fs::read_to_string(evidence_of(&prompt)).unwrap();
    assert!(evidence.contains("echo: Why is the export slow?"), "{evidence}");

    // It may file only to Loom, and an Issue filed from it names the Chat it came from.
    let refused = call_tool(
        &app,
        &session,
        "propose_issues",
        json!({ "issues": [proposed("The export is slow", "bug", "project")] }),
    )
    .await;
    assert_eq!(refused["isError"], true, "{refused}");

    let result = call_tool(
        &app,
        &session,
        "propose_issues",
        json!({ "issues": [proposed("Chats forget the model", "bug", "loom")] }),
    )
    .await;
    assert_eq!(result["isError"], false, "{result}");
    let draft = pending_draft(&session).await;
    assert_eq!(chat_page(&app, &chat).await["retros"][0]["needs_you"], true);

    app.put(format!("/drafts/{}", draft.id))
        .json(json!({ "decision": "approve", "ticked": [1] }))
        .await
        .assert_redirect();

    let on_loom = github(Path::new(&loom.path))["issues"].as_array().unwrap().clone();
    let filed = on_loom.last().unwrap();
    assert_eq!(filed["title"], "Chats forget the model");
    let origin = filed["body"]
        .as_str()
        .unwrap()
        .trim_end()
        .lines()
        .last()
        .unwrap()
        .to_owned();
    assert!(
        origin.contains("Retro on the Chat \"Why is the export slow?\"")
            && origin.contains(&format!("Session {}", chat.id)),
        "{origin}"
    );
    assert_eq!(Retro::find_or_fail(retro.id).await.unwrap().filed, 1);
    assert_eq!(chat_page(&app, &chat).await["retros"][0]["filed"], 1);
}

#[laravel::test]
async fn a_chats_page_lists_its_retros_with_when_they_ran_and_what_they_filed(app: Application) {
    let repository = on_github(
        "retro-chat-listed",
        "https://github.com/acme/widgets.git",
        json!([]),
        &[],
    );
    let project = register(&app, &repository).await;
    let chat = start_chat(&app, Some(&project), "Why is the export slow?").await;
    session_in_state(chat.id, state::IDLE).await;
    let other = start_chat(&app, Some(&project), "Something else").await;
    session_in_state(other.id, state::IDLE).await;

    let (first, _) = start_chat_retro(&app, &chat).await;
    let (second, _) = start_chat_retro(&app, &chat).await;
    start_chat_retro(&app, &other).await;
    update!(Retro::query().filter(Retro::id.eq(first.id)) { filed: 2_i64 })
        .await
        .unwrap();

    let page = chat_page(&app, &chat).await;
    let retros = page["retros"].as_array().unwrap();
    assert_eq!(retros.len(), 2);
    assert_eq!(retros[0]["id"], second.id);
    assert_eq!(retros[0]["session_id"], second.session_id);
    assert_eq!(retros[0]["filed"], 0);
    assert_eq!(retros[1]["id"], first.id);
    assert_eq!(retros[1]["filed"], 2);
    assert!(retros[1]["created_at"].is_string());

    // Ending a Retro goes back to the Chat it looked back on.
    app.delete(format!("/sessions/{}", second.session_id))
        .await
        .assert_redirect_to(format!("/sessions/{}", chat.id));
}

#[laravel::test]
async fn a_retro_started_while_the_chat_is_working_leaves_the_chat_running(app: Application) {
    let repository = on_github(
        "retro-chat-working",
        "https://github.com/acme/widgets.git",
        json!([]),
        &[],
    );
    let project = register(&app, &repository).await;
    let chat = start_chat(&app, Some(&project), "hang forever").await;
    session_in_state(chat.id, state::WORKING).await;

    // The Retro's prompt names the Chat, so the fake Claude Code hangs on it too: don't wait for it.
    app.post(format!("/sessions/{}/retros", chat.id))
        .await
        .assert_redirect();
    let retro = Retro::first_where(Retro::chat_session_id.eq(chat.id))
        .await
        .unwrap()
        .expect("a Retro");
    session_in_state(retro.session_id, state::WORKING).await;

    assert_eq!(Session::find_or_fail(chat.id).await.unwrap().state, state::WORKING);
}

#[laravel::test]
async fn deleting_a_chat_forgets_its_retros_and_their_scratch_folders(app: Application) {
    let chat = start_chat(&app, None, "Why is the export slow?").await;
    session_in_state(chat.id, state::IDLE).await;
    register_loom(&app, json!([])).await;
    let (retro, session) = start_chat_retro(&app, &chat).await;
    let evidence = retro.evidence_path.clone().expect("its evidence file");
    assert!(Path::new(&evidence).exists());

    app.delete(format!("/chats/{}", chat.id))
        .header("Referer", format!("/sessions/{}", session.id))
        .await
        .assert_redirect_to("/");

    assert!(Retro::find(retro.id).await.unwrap().is_none());
    assert!(
        !Path::new(&evidence).exists(),
        "the Chat's Transcript is left in the evidence"
    );
    assert!(Session::find(session.id).await.unwrap().is_none());
    assert!(transcript(session.id).await.is_empty());
    assert!(
        !Path::new(&session.cwd).exists(),
        "the Retro's scratch folder is left behind"
    );
}

#[laravel::test]
async fn deleting_an_effort_forgets_its_retros(app: Application) {
    let loom = register_loom(&app, json!([])).await;
    let (effort, grill) = start_effort(&app, &loom, "Say hello.").await;
    session_in_state(grill.id, state::IDLE).await;
    let (retro, session) = start_retro(&app, &effort).await;

    let evidence = retro.evidence_path.clone().expect("its evidence file");

    app.post(format!("/efforts/{}/deletion", effort.id))
        .header("Referer", format!("/sessions/{}", session.id))
        .await
        .assert_redirect_to(format!("/projects/{}", effort.project_id));
    eventually("Loom to forget the Effort", async || {
        Effort::find(effort.id).await.unwrap().is_none().then_some(())
    })
    .await;

    assert!(Retro::find(retro.id).await.unwrap().is_none());
    assert!(!Path::new(&evidence).exists());
    assert!(Session::find(session.id).await.unwrap().is_none());
    assert!(Session::find(grill.id).await.unwrap().is_none());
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

async fn effort_of(user: &User, project: &Project, title: &str) -> Effort {
    create!(Effort {
        user_id: user.id,
        project_id: project.id,
        title: title,
        idea: "Say hello to the user.",
        slug: (title.to_lowercase().replace([' ', '\x27'], "-")),
        branch: (format!("loom/effort-{}", project.id)),
        worktree_path: (project.path.clone()),
        stage: "implement",
    })
    .await
    .unwrap()
}

async fn session_of(user: &User, project: &Project, effort: Option<&Effort>, kind: &str, title: &str) -> Session {
    create!(Session {
        user_id: user.id,
        project_id: project.id,
        effort_id: (effort.map(|effort| effort.id)),
        kind: kind,
        title: title,
        cwd: (project.path.clone()),
        claude_session_id: (laravel::str::uuid().to_string()),
        mcp_token: (laravel::str::random(16)),
        state: state::IDLE,
        permission_mode: "default",
    })
    .await
    .unwrap()
}

/// A Project on (fake) GitHub, made without a request, so no User needs to register it.
async fn project_on_github(name: &str) -> Project {
    let repository = on_github(name, "https://github.com/acme/widgets.git", json!([]), &[]);

    create!(Project {
        name: name,
        path: (repository.display().to_string())
    })
    .await
    .unwrap()
}

#[laravel::test(app = served)]
async fn another_users_retro_is_not_found_on_show_and_on_every_action(app: Application) {
    let ada = user("Ada").await;
    let grace = user("Grace").await;
    let project = project_on_github("retro-theirs").await;
    let effort = effort_of(&grace, &project, "Grace's greeting").await;
    let session = session_of(&grace, &project, None, kind::RETRO, "Retro: Grace's greeting").await;
    create!(Retro {
        user_id: grace.id,
        effort_id: effort.id,
        session_id: session.id,
    })
    .await
    .unwrap();
    let draft = create!(Draft {
        session_id: session.id,
        kind: draft_kind::PROPOSED_ISSUES,
        status: draft_status::PENDING,
        payload: (json!({ "issues": [proposed("Lint is slow", "enhancement", "project")] })),
    })
    .await
    .unwrap();

    app.get(format!("/sessions/{}", session.id))
        .acting_as(&ada)
        .await
        .assert_not_found();
    app.put(format!("/drafts/{}", draft.id))
        .acting_as(&ada)
        .json(json!({ "decision": "approve", "ticked": [1] }))
        .await
        .assert_not_found();
    app.delete(format!("/sessions/{}", session.id))
        .acting_as(&ada)
        .await
        .assert_not_found();

    assert_eq!(
        Draft::find_or_fail(draft.id).await.unwrap().status,
        draft_status::PENDING
    );
    assert_eq!(Retro::find_or_fail(1).await.unwrap().filed, 0);
}

#[laravel::test(app = served)]
async fn a_retro_cant_start_on_another_users_chat_or_effort(app: Application) {
    let ada = user("Ada").await;
    let grace = user("Grace").await;
    let project = project_on_github("retro-on-theirs").await;
    let effort = effort_of(&grace, &project, "Grace's greeting").await;
    let chat = session_of(&grace, &project, None, kind::CHAT, "Grace's chat").await;

    app.post(format!("/efforts/{}/retros", effort.id))
        .acting_as(&ada)
        .await
        .assert_not_found();
    app.post(format!("/sessions/{}/retros", chat.id))
        .acting_as(&ada)
        .await
        .assert_not_found();

    assert_eq!(Retro::query().count().await.unwrap(), 0);
}

#[laravel::test(app = served)]
async fn a_retros_evidence_holds_only_the_users_own_work(app: Application) {
    let ada = user("Ada").await;
    let grace = user("Grace").await;
    let project = project_on_github("retro-own-evidence").await;
    let effort = effort_of(&ada, &project, "Ada's greeting").await;
    session_of(&ada, &project, Some(&effort), kind::GRILL, "Ada's Grill").await;
    session_of(&grace, &project, Some(&effort), kind::GRILL, "Grace's Grill").await;

    let response = app.post(format!("/efforts/{}/retros", effort.id)).acting_as(&ada).await;
    let retro = Retro::query().first().await.unwrap().expect("a Retro");
    response.assert_redirect_to(format!("/sessions/{}", retro.session_id));
    assert_eq!(retro.user_id, ada.id);

    let session = session_in_state(retro.session_id, state::IDLE).await;
    assert_eq!(session.user_id, ada.id);
    let evidence = std::fs::read_to_string(evidence_of(&prompt_of(&session).await)).unwrap();
    assert!(evidence.contains("Ada's Grill"), "{evidence}");
    assert!(!evidence.contains("Grace's Grill"), "{evidence}");
}

const NO_TOKEN: &str = "Set a GitHub token in your settings for Loom to reach GitHub as you.";

/// Each command the fake GitHub logged, as its first two words and the token it ran with: those
/// that changed it, or those that only read from it.
fn ran_with(repository: &Path, reads: bool) -> Vec<(String, Value)> {
    let logged: Vec<Value> = if reads {
        std::fs::read_to_string(repository.join(".git/fake-github-reads.log"))
            .unwrap_or_default()
            .lines()
            .map(|line| serde_json::from_str(line).unwrap())
            .collect()
    } else {
        github(repository)["log"].as_array().cloned().unwrap_or_default()
    };

    logged
        .iter()
        .map(|logged| {
            let args = logged["args"].as_array().unwrap();
            let command = format!("{} {}", args[0].as_str().unwrap(), args[1].as_str().unwrap());

            (command, logged["token"].clone())
        })
        .collect()
}

/// Starts a Retro of the User's on their Effort in the Project, and has it propose one Issue for
/// the Project. The Retro Session and its pending Draft.
async fn retro_proposing(app: &Application, user: &User, project: &Project) -> (Session, Draft) {
    let effort = effort_of(user, project, "A greeting").await;
    app.post(format!("/efforts/{}/retros", effort.id))
        .acting_as(user)
        .await
        .assert_redirect();
    let retro = Retro::query().first().await.unwrap().expect("a Retro");
    let session = session_in_state(retro.session_id, state::IDLE).await;

    let result = call_tool(
        app,
        &session,
        "propose_issues",
        json!({ "issues": [proposed("AGENTS.md doesn't name the test command", "enhancement", "project")] }),
    )
    .await;
    assert_eq!(result["isError"], false, "{result}");
    let draft = pending_draft(&session).await;

    (session, draft)
}

#[laravel::test(app = served)]
async fn a_retro_reads_and_files_its_issues_with_its_users_token(app: Application) {
    let ada = user("Ada").await;
    app.put("/settings/github-token")
        .acting_as(&ada)
        .form([("github_token", "ghp_ada")])
        .await
        .assert_valid(&["github_token"]);
    let ada = User::find_or_fail(ada.id).await.unwrap();
    let project = project_on_github("retro-token").await;
    let repository = PathBuf::from(&project.path);
    let (session, draft) = retro_proposing(&app, &ada, &project).await;

    app.put(format!("/drafts/{}", draft.id))
        .acting_as(&ada)
        .json(json!({ "decision": "approve", "ticked": [1] }))
        .await
        .assert_redirect();

    assert_eq!(github(&repository)["issues"].as_array().unwrap().len(), 1);
    let changed = ran_with(&repository, false);
    assert!(changed.iter().any(|(ran, _)| ran == "issue create"), "{changed:?}");
    assert!(changed.iter().all(|(_, token)| token == "ghp_ada"), "{changed:?}");
    let read = ran_with(&repository, true);
    assert!(
        read.iter().any(|(ran, _)| ran == "issue list"),
        "the prompt's open Issues: {read:?}"
    );
    assert!(read.iter().all(|(_, token)| token == "ghp_ada"), "{read:?}");
    session_in_state(session.id, state::ENDED).await;
}

#[laravel::test(app = served)]
async fn a_retro_of_a_user_without_a_token_reads_no_issues_and_files_none(app: Application) {
    let bob = user("Bob").await;
    let project = project_on_github("retro-no-token").await;
    let repository = PathBuf::from(&project.path);
    let (session, draft) = retro_proposing(&app, &bob, &project).await;

    let response = app
        .put(format!("/drafts/{}", draft.id))
        .acting_as(&bob)
        .header("Referer", format!("/sessions/{}", session.id))
        .json(json!({ "decision": "approve", "ticked": [1] }))
        .follow_redirects()
        .await;

    let flash = Value::Object(response.assert_inertia().page().flash.clone());
    assert!(
        flash["error"].as_str().unwrap_or_default().contains(NO_TOKEN),
        "{flash}"
    );
    assert_eq!(pending_draft(&session).await.id, draft.id);
    assert!(github(&repository)["issues"].as_array().unwrap().is_empty());
    assert!(ran_with(&repository, false).is_empty());
    assert!(ran_with(&repository, true).is_empty());
}
