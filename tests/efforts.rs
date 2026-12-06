mod support;

use std::path::Path;

use app::models::effort::{route, stage};
use app::models::session::{kind, state};
use app::models::ticket::state as ticket_state;
use app::models::{Draft, Effort, GateRun, Project, Retro, Session, Ticket, User, WaitingPoint};
use app::sessions::SessionHub;
use app::updates::{Update, Updates};
use laravel::model::{create, update};
use laravel::testing::prelude::*;
use serde_json::Value;
use support::{call_tool, eventually, git, plain_folder, repository, session_in_state, transcript, try_git};

/// Registers a repository with the given `.loom` files as a Project and starts an Effort in it.
async fn start_effort(app: &Application, name: &str, loom_files: &[(&str, &str)]) -> Effort {
    start_effort_with(app, name, loom_files, json!({})).await
}

/// Starts an Effort as `start_effort` does, with `extra` added to what the Start dialog posts.
async fn start_effort_with(app: &Application, name: &str, loom_files: &[(&str, &str)], extra: Value) -> Effort {
    let repository = repository(name);

    for (file, contents) in loom_files {
        let path = repository.join(".loom").join(file);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, contents).unwrap();
    }

    app.post("/projects")
        .json(json!({ "path": repository.display().to_string() }))
        .await
        .assert_redirect();
    let project = Project::query()
        .order_by(Project::id.desc())
        .first()
        .await
        .unwrap()
        .unwrap();

    let mut body = json!({ "title": "Add a greeting", "idea": "Say hello to the user." });
    for (key, value) in extra.as_object().into_iter().flatten() {
        body[key] = value.clone();
    }

    app.post(format!("/projects/{}/efforts", project.id))
        .json(body)
        .await
        .assert_redirect();

    Effort::query()
        .order_by(Effort::id.desc())
        .first()
        .await
        .unwrap()
        .expect("an Effort")
}

async fn session_of(effort_id: i64, session_kind: &str) -> Session {
    eventually(&format!("a {session_kind} Session"), async || {
        Session::query()
            .filter(Session::effort_id.eq(effort_id) & Session::kind.eq(session_kind))
            .order_by(Session::id.desc())
            .first()
            .await
            .unwrap()
    })
    .await
}

async fn advance(app: &Application, effort: &Effort, to: &str) {
    app.post(format!("/efforts/{}/advance", effort.id))
        .json(json!({ "stage": to }))
        .await
        .assert_redirect();

    assert_eq!(Effort::find_or_fail(effort.id).await.unwrap().stage, to);
}

async fn pending_draft(effort_id: i64, draft_kind: &str) -> Draft {
    Draft::first_where(Draft::effort_id.eq(effort_id) & Draft::kind.eq(draft_kind) & Draft::status.eq("pending"))
        .await
        .unwrap()
        .expect("a pending Draft")
}

/// The Ticket once it is in the wanted state, and the Local Tracker has published that on the
/// Effort's branch.
async fn ticket_in_state(effort_id: i64, position: i64, wanted: &str) -> Ticket {
    let ticket = eventually(&format!("Ticket {position} to be {wanted}"), async || {
        Ticket::first_where(Ticket::effort_id.eq(effort_id) & Ticket::position.eq(position))
            .await
            .unwrap()
            .filter(|ticket| ticket.state == wanted)
    })
    .await;
    let effort = Effort::find_or_fail(effort_id).await.unwrap();
    let tickets = format!("docs/efforts/{}/tickets/", effort.slug);
    let file = eventually("the Ticket's file", async || {
        try_on_branch(&effort, &["ls-tree", "--name-only", &effort.branch, &tickets])?
            .lines()
            .find(|file| file.starts_with(&format!("{tickets}{position:02}-")))
            .map(str::to_owned)
    })
    .await;

    published_as(&effort, &file, wanted).await;

    ticket
}

async fn settled(effort_id: i64) -> Effort {
    eventually("Loom to finish its step", async || {
        Effort::find(effort_id)
            .await
            .unwrap()
            .filter(|effort| effort.busy.is_none())
    })
    .await
}

/// Does a Ticket's work the way an agent would: a commit in the Ticket's Worktree.
fn commit_file(worktree: &str, file: &str, contents: &str) {
    std::fs::write(Path::new(worktree).join(file), contents).unwrap();
    git(Path::new(worktree), &["add", "-A"]);
    git(Path::new(worktree), &["commit", "-q", "-m", &format!("add {file}")]);
}

async fn finish_work(app: &Application, ticket: &Ticket) -> Value {
    let session = Session::find_or_fail(ticket.session_id.unwrap()).await.unwrap();

    call_tool(app, &session, "finish_work", json!({ "summary": "Done." })).await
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

async fn through_tickets(app: &Application, effort: &Effort, tickets: Value) {
    through_spec(app, effort).await;
    advance(app, effort, stage::TICKETS).await;
    approve_tickets(app, effort, tickets).await;
}

async fn through_spec(app: &Application, effort: &Effort) {
    let grill = session_of(effort.id, kind::GRILL).await;
    session_in_state(grill.id, state::IDLE).await;

    advance(app, effort, stage::SPEC).await;
    session_in_state(grill.id, state::IDLE).await;
    call_tool(
        app,
        &grill,
        "submit_spec",
        json!({ "title": "Greeting", "body": "## Problem Statement\n\nNo greeting." }),
    )
    .await;
    let draft = pending_draft(effort.id, "spec").await;
    app.put(format!("/drafts/{}", draft.id))
        .json(json!({ "decision": "approve" }))
        .await
        .assert_redirect();
    settled(effort.id).await;
}

async fn approve_tickets(app: &Application, effort: &Effort, tickets: Value) {
    let slicer = session_of(effort.id, kind::TICKETS).await;
    session_in_state(slicer.id, state::IDLE).await;
    call_tool(app, &slicer, "submit_tickets", json!({ "tickets": tickets })).await;
    let draft = pending_draft(effort.id, "tickets").await;
    app.put(format!("/drafts/{}", draft.id))
        .json(json!({ "decision": "approve" }))
        .await
        .assert_redirect();
    settled(effort.id).await;
}

fn ticket(title: &str, blocked_by: &[i64]) -> Value {
    json!({
        "title": title,
        "what_to_build": format!("Build {title}."),
        "acceptance_criteria": ["It works."],
        "blocked_by": blocked_by,
        "size": "M",
    })
}

#[laravel::test]
async fn starting_an_effort_cuts_its_worktree_and_opens_the_grill(app: Application) {
    let effort = start_effort(&app, "start", &[]).await;

    assert_eq!(effort.stage, stage::GRILL);
    assert!(effort.branch.starts_with("loom/add-a-greeting-"));
    assert!(Path::new(&effort.worktree_path).join("README.md").exists());

    let grill = session_of(effort.id, kind::GRILL).await;
    session_in_state(grill.id, state::IDLE).await;

    assert_eq!(grill.cwd, effort.worktree_path);
    app.get(format!("/sessions/{}", grill.id))
        .await
        .assert_inertia()
        .component("Sessions/Show")
        .equals("details.branch", &effort.branch);
    assert_eq!(
        transcript(grill.id).await[0].data["text"],
        "/loom:grill-with-docs Add a greeting\n\nSay hello to the user."
    );

    let project = Project::find_or_fail(effort.project_id).await.unwrap();
    assert_eq!(
        git(Path::new(&project.path), &["status", "--porcelain"]),
        "",
        "the Worktree shows in git status"
    );
}

#[laravel::test]
async fn an_effort_started_without_a_route_is_quick(app: Application) {
    let effort = start_effort(&app, "quick-route", &[]).await;

    assert_eq!(effort.route, route::QUICK);
    assert_eq!(effort.stage, stage::GRILL);

    app.get(format!("/efforts/{}", effort.id))
        .await
        .assert_inertia()
        .equals("effort.route", route::QUICK)
        .equals(
            "effort.stages",
            json!(["grill", "implement", "review", "gates", "merge", "done"]),
        );
    app.get(format!("/projects/{}", effort.project_id))
        .await
        .assert_inertia()
        .equals("efforts.0.route", route::QUICK);
}

#[laravel::test]
async fn an_effort_started_on_the_full_route_is_full(app: Application) {
    let effort = start_effort_with(&app, "full-route", &[], json!({ "route": "full" })).await;

    assert_eq!(effort.route, route::FULL);
    app.get(format!("/efforts/{}", effort.id))
        .await
        .assert_inertia()
        .equals("effort.route", route::FULL)
        .equals(
            "effort.stages",
            json!([
                "grill",
                "spec",
                "tickets",
                "implement",
                "review",
                "gates",
                "merge",
                "done"
            ]),
        );
}

async fn grill_prompt(effort: &Effort) -> (Session, String) {
    let grill = session_of(effort.id, kind::GRILL).await;
    session_in_state(grill.id, state::IDLE).await;
    let prompt = transcript(grill.id).await[0].data["text"].as_str().unwrap().to_owned();

    (grill, prompt)
}

#[laravel::test]
async fn an_architecture_effort_is_a_full_effort_whose_grill_opens_with_the_scan(app: Application) {
    let effort = start_effort_with(
        &app,
        "architecture",
        &[],
        json!({ "architecture": true, "title": null, "idea": "the sessions module" }),
    )
    .await;

    assert_eq!(effort.route, route::FULL);
    assert_eq!(effort.stage, stage::GRILL);
    assert_eq!(effort.title, "Improve architecture");
    assert_eq!(effort.idea, "the sessions module");
    assert!(effort.architecture);
    assert!(effort.branch.starts_with("loom/improve-architecture-"));

    let (grill, prompt) = grill_prompt(&effort).await;
    assert!(prompt.starts_with("/loom:improve-codebase-architecture "), "{prompt}");
    assert!(prompt.contains("the sessions module"), "{prompt}");
    assert_eq!(grill.permission_mode, "default");

    app.get(format!("/efforts/{}", effort.id))
        .await
        .assert_inertia()
        .equals("effort.route", route::FULL)
        .equals("effort.architecture", true);
}

#[laravel::test]
async fn an_architecture_effort_keeps_the_title_it_is_given_and_needs_no_direction(app: Application) {
    let effort = start_effort_with(
        &app,
        "architecture-titled",
        &[],
        json!({ "architecture": true, "title": "Deepen the hub", "idea": "" }),
    )
    .await;

    assert_eq!(effort.title, "Deepen the hub");
    assert!(effort.architecture);

    let (_, prompt) = grill_prompt(&effort).await;
    assert!(prompt.starts_with("/loom:improve-codebase-architecture "), "{prompt}");

    // An Architecture scan begins a Full Effort, never a Quick one.
    app.post(format!("/projects/{}/efforts", effort.project_id))
        .json(json!({ "architecture": true, "route": "quick" }))
        .await
        .assert_invalid(&["route"]);
}

#[laravel::test]
async fn the_architecture_grill_follows_the_project_configs_stages_scan(app: Application) {
    let effort = start_effort_with(
        &app,
        "architecture-config",
        &[(
            "config.yaml",
            "stages:\n  scan:\n    skill: house:scan\n    permission_mode: plan\n    model: sonnet\n    reasoning_level: low\n  grill:\n    model: opus\n",
        )],
        json!({ "architecture": true, "idea": "the sessions module" }),
    )
    .await;

    let (grill, prompt) = grill_prompt(&effort).await;
    assert!(prompt.starts_with("/house:scan "), "{prompt}");
    assert!(prompt.contains("the sessions module"), "{prompt}");
    assert_eq!(grill.permission_mode, "plan");
    assert_eq!(
        (grill.model.as_deref(), grill.reasoning_level.as_deref()),
        (Some("sonnet"), Some("low"))
    );
}

#[laravel::test]
async fn an_ordinary_full_effort_still_needs_a_title_and_grills_with_the_grill_stage(app: Application) {
    let repository = repository("full-needs-title");
    app.post("/projects")
        .json(json!({ "path": repository.display().to_string() }))
        .await
        .assert_redirect();
    let project = Project::query().first().await.unwrap().unwrap();

    app.post(format!("/projects/{}/efforts", project.id))
        .json(json!({ "title": "  ", "idea": "Say hello.", "route": "full" }))
        .await
        .assert_status(422);
    assert_eq!(Effort::query().count().await.unwrap(), 0);

    let effort = start_effort_with(
        &app,
        "full-not-scan",
        &[(
            "config.yaml",
            "stages:\n  scan:\n    skill: house:scan\n    model: sonnet\n",
        )],
        json!({ "route": "full" }),
    )
    .await;

    assert!(!effort.architecture);
    let (grill, prompt) = grill_prompt(&effort).await;
    assert!(prompt.starts_with("/loom:grill-with-docs Add a greeting"), "{prompt}");
    assert_eq!(grill.model, None);
}

fn opportunity(title: &str, strength: &str) -> Value {
    json!({
        "title": title,
        "files": ["src/sessions/mod.rs", "src/sessions/pump.rs"],
        "problem": "The hub is shallow.",
        "change": "Fold the pump into the hub.",
        "benefits": "One place to test.",
        "strength": strength,
    })
}

fn scan() -> Value {
    let mut deep = opportunity("Deepen the hub", "strong");
    deep["adr_conflict"] = json!("ADR 0001 keeps the protocol apart.");
    deep["before"] = json!("graph TD; A-->B");
    deep["after"] = json!("graph TD; A");

    json!({ "opportunities": [opportunity("Split the factory", "speculative"), deep], "top": 2 })
}

async fn tool_names(app: &Application, session: &Session) -> Vec<String> {
    let listed = app
        .post(format!("/api/mcp/{}", session.mcp_token))
        .json(json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" }))
        .await;

    listed.json()["result"]["tools"]
        .as_array()
        .unwrap()
        .iter()
        .map(|tool| tool["name"].as_str().unwrap().to_owned())
        .collect()
}

async fn pending_scan(session_id: i64) -> WaitingPoint {
    WaitingPoint::first_where(
        WaitingPoint::session_id.eq(session_id) & WaitingPoint::kind.eq("scan") & WaitingPoint::status.eq("pending"),
    )
    .await
    .unwrap()
    .expect("a pending scan")
}

#[laravel::test]
async fn submit_scan_is_only_the_architecture_grills(app: Application) {
    let effort = start_effort(&app, "scan-ordinary", &[]).await;
    let (grill, _) = grill_prompt(&effort).await;

    assert!(!tool_names(&app, &grill).await.contains(&"submit_scan".to_owned()));
    let refused = call_tool(&app, &grill, "submit_scan", scan()).await;
    assert_eq!(refused["isError"], true, "{refused}");

    let bug = start_bug(&app, "scan-bug", &[]).await;
    let diagnose = session_of(bug.id, kind::DIAGNOSE).await;
    let refused = call_tool(&app, &diagnose, "submit_scan", scan()).await;
    assert_eq!(refused["isError"], true, "{refused}");

    assert_eq!(WaitingPoint::query().count().await.unwrap(), 0);
}

#[laravel::test]
async fn the_architecture_grills_scan_waits_in_the_transcript_as_needs_you(app: Application) {
    let effort = start_effort_with(&app, "scan-waits", &[], json!({ "architecture": true })).await;
    let (grill, _) = grill_prompt(&effort).await;
    assert!(tool_names(&app, &grill).await.contains(&"submit_scan".to_owned()));

    let taken = call_tool(&app, &grill, "submit_scan", scan()).await;
    assert_eq!(taken["isError"], false, "{taken}");

    let waiting_point = pending_scan(grill.id).await;
    assert_eq!(waiting_point.payload["top"], 2);
    assert_eq!(waiting_point.payload["opportunities"][1]["title"], "Deepen the hub");
    assert_eq!(waiting_point.payload["opportunities"][1]["before"], "graph TD; A-->B");
    session_in_state(grill.id, state::NEEDS_YOU).await;

    let shown = transcript(grill.id)
        .await
        .into_iter()
        .find(|event| event.kind == "waiting_point")
        .expect("the report in the Transcript");
    assert_eq!(shown.data["kind"], "scan");
    assert_eq!(shown.data["top"], 2);
    assert_eq!(
        shown.data["opportunities"][1]["adr_conflict"],
        "ADR 0001 keeps the protocol apart."
    );
    assert_eq!(shown.data["opportunities"][0]["files"][1], "src/sessions/pump.rs");
}

#[laravel::test]
async fn a_malformed_scan_is_refused(app: Application) {
    let effort = start_effort_with(&app, "scan-malformed", &[], json!({ "architecture": true })).await;
    let (grill, _) = grill_prompt(&effort).await;

    let mut missing = scan();
    missing["opportunities"][0].as_object_mut().unwrap().remove("problem");
    let mut unknown_strength = scan();
    unknown_strength["opportunities"][0]["strength"] = json!("huge");
    let mut no_files = scan();
    no_files["opportunities"][0]["files"] = json!("src/lib.rs");
    let mut top_too_far = scan();
    top_too_far["top"] = json!(3);
    let mut top_zero = scan();
    top_zero["top"] = json!(0);
    let empty = json!({ "opportunities": [], "top": 1 });

    for malformed in [missing, unknown_strength, no_files, top_too_far, top_zero, empty] {
        let refused = call_tool(&app, &grill, "submit_scan", malformed.clone()).await;
        assert_eq!(refused["isError"], true, "{malformed}");
    }

    assert_eq!(WaitingPoint::query().count().await.unwrap(), 0);
}

#[laravel::test]
async fn none_of_these_sends_the_feedback_and_keeps_the_title(app: Application) {
    let effort = start_effort_with(&app, "scan-none", &[], json!({ "architecture": true, "title": null })).await;
    let (grill, _) = grill_prompt(&effort).await;
    call_tool(&app, &grill, "submit_scan", scan()).await;
    let waiting_point = pending_scan(grill.id).await;

    app.put(format!("/waiting-points/{}", waiting_point.id))
        .json(json!({ "decision": "none", "message": "Look at the factory instead." }))
        .await
        .assert_redirect();

    let resolved = WaitingPoint::find_or_fail(waiting_point.id).await.unwrap();
    assert_eq!(resolved.status, "resolved");
    eventually("the feedback to reach the Session", async || {
        transcript(grill.id)
            .await
            .iter()
            .any(|event| {
                event.kind == "user"
                    && event.data["text"]
                        .as_str()
                        .unwrap()
                        .contains("Look at the factory instead.")
            })
            .then_some(())
    })
    .await;
    session_in_state(grill.id, state::IDLE).await;

    assert_eq!(
        Effort::find_or_fail(effort.id).await.unwrap().title,
        "Improve architecture"
    );
    let events = transcript(grill.id).await;
    let report = events.iter().find(|event| event.kind == "waiting_point").unwrap();
    assert_eq!(report.data["opportunities"].as_array().unwrap().len(), 2);
    assert!(events.iter().any(|event| event.kind == "waiting_point_resolved"));
}

/// Puts the Effort's Project on (fake) GitHub, with no Issues yet.
fn on_github(project: &Project) {
    let checkout = Path::new(&project.path);
    git(
        checkout,
        &["remote", "add", "origin", "https://github.com/acme/widgets.git"],
    );
    std::fs::write(
        checkout.join(".git/fake-github.json"),
        json!({ "issues": [], "labels": [] }).to_string(),
    )
    .unwrap();
}

fn filed_issues(project: &Project) -> Vec<Value> {
    let github: Value =
        serde_json::from_str(&std::fs::read_to_string(Path::new(&project.path).join(".git/fake-github.json")).unwrap())
            .unwrap();

    github["issues"].as_array().unwrap().clone()
}

/// Waits until the Session has been sent a message containing `text`, and returns it.
async fn sent(session_id: i64, text: &str) -> String {
    eventually(&format!("a message with {text}"), async || {
        transcript(session_id).await.into_iter().find_map(|event| {
            let sent = event.data["text"].as_str().unwrap_or_default();

            (event.kind == "user" && sent.contains(text)).then(|| sent.to_owned())
        })
    })
    .await
}

#[laravel::test]
async fn carrying_an_opportunity_retitles_the_effort_and_proposes_the_rest_as_issues(app: Application) {
    let effort = start_effort_with(&app, "scan-carry", &[], json!({ "architecture": true, "title": null })).await;
    let project = Project::find_or_fail(effort.project_id).await.unwrap();
    on_github(&project);
    let (grill, _) = grill_prompt(&effort).await;
    call_tool(&app, &grill, "submit_scan", scan()).await;
    let waiting_point = pending_scan(grill.id).await;

    app.put(format!("/waiting-points/{}", waiting_point.id))
        .json(json!({ "decision": "pick", "pick": 1 }))
        .await
        .assert_redirect();

    let carried = Effort::find_or_fail(effort.id).await.unwrap();
    assert_eq!(carried.title, "Split the factory");
    assert_eq!(carried.branch, effort.branch);
    assert_eq!(carried.slug, effort.slug);
    assert_eq!(carried.stage, stage::GRILL);
    assert_eq!(
        WaitingPoint::find_or_fail(waiting_point.id).await.unwrap().status,
        "resolved"
    );

    // The pick reaches the Grill, which carries on.
    sent(grill.id, "Split the factory").await;
    session_in_state(grill.id, state::IDLE).await;

    // The report and the pick stay readable in the Transcript.
    let events = transcript(grill.id).await;
    let report = events.iter().find(|event| event.kind == "waiting_point").unwrap();
    assert_eq!(report.data["opportunities"].as_array().unwrap().len(), 2);
    let resolved = events
        .iter()
        .find(|event| event.kind == "waiting_point_resolved")
        .unwrap();
    assert!(
        resolved.data["note"].as_str().unwrap().contains("Split the factory"),
        "{}",
        resolved.data
    );

    // The opportunity left over waits as proposed Issues on the Effort.
    let draft = Draft::first_where(Draft::kind.eq("proposed_issues"))
        .await
        .unwrap()
        .expect("a proposed Issues Draft");
    assert_eq!(draft.status, "pending");
    assert_eq!(draft.effort_id, Some(effort.id));
    assert_eq!(draft.session_id, grill.id);
    let issues = draft.payload["issues"].as_array().unwrap();
    assert_eq!(issues.len(), 1);
    assert_eq!(issues[0]["title"], "Deepen the hub");
    assert_eq!(issues[0]["category"], "enhancement");
    assert_eq!(issues[0]["target"], "project");
    let body = issues[0]["body"].as_str().unwrap();
    for part in [
        "src/sessions/mod.rs",
        "The hub is shallow.",
        "Fold the pump into the hub.",
        "One place to test.",
        "ADR 0001 keeps the protocol apart.",
        "```mermaid\ngraph TD; A-->B\n```",
        "```mermaid\ngraph TD; A\n```",
    ] {
        assert!(body.contains(part), "{part} in {body}");
    }
    app.get(format!("/efforts/{}", effort.id))
        .await
        .assert_inertia()
        .equals("effort.title", "Split the factory")
        .equals("drafts.0.id", draft.id);

    // The Grill can't rework them, so they are filed or dropped, not sent back.
    app.put(format!("/drafts/{}", draft.id))
        .json(json!({ "decision": "request_changes", "feedback": "Fewer, please." }))
        .await
        .assert_status(422);
    assert_eq!(Draft::find_or_fail(draft.id).await.unwrap().status, "pending");

    app.put(format!("/drafts/{}", draft.id))
        .json(json!({ "decision": "approve", "ticked": [1] }))
        .await
        .assert_redirect();

    let filed = filed_issues(&project);
    assert_eq!(filed.len(), 1);
    assert_eq!(filed[0]["title"], "Deepen the hub");
    assert_eq!(filed[0]["labels"], json!(["enhancement", "needs-triage"]));
    let filed_body = filed[0]["body"].as_str().unwrap();
    assert!(filed_body.contains("```mermaid\ngraph TD; A-->B\n```"), "{filed_body}");
    let origin = filed_body.trim_end().lines().last().unwrap();
    assert!(
        origin.contains("Architecture scan") && origin.contains("\"Split the factory\""),
        "{filed_body}"
    );
    assert_eq!(Draft::find_or_fail(draft.id).await.unwrap().status, "approved");

    // Filing leaves the Grill running.
    let grill_after = Session::find_or_fail(grill.id).await.unwrap();
    assert_ne!(grill_after.state, state::ENDED);
}

#[laravel::test]
async fn carrying_an_opportunity_without_a_github_tracker_proposes_nothing(app: Application) {
    let effort = start_effort_with(&app, "scan-carry-local", &[], json!({ "architecture": true })).await;
    let (grill, _) = grill_prompt(&effort).await;
    call_tool(&app, &grill, "submit_scan", scan()).await;
    let waiting_point = pending_scan(grill.id).await;

    app.put(format!("/waiting-points/{}", waiting_point.id))
        .json(json!({ "decision": "pick", "pick": 2 }))
        .await
        .assert_redirect();

    let carried = Effort::find_or_fail(effort.id).await.unwrap();
    assert_eq!(carried.title, "Deepen the hub");
    assert_eq!(carried.branch, effort.branch);
    sent(grill.id, "Deepen the hub").await;
    session_in_state(grill.id, state::IDLE).await;
    assert_eq!(Draft::query().count().await.unwrap(), 0);
}

#[laravel::test]
async fn a_pick_must_name_one_of_the_scans_opportunities(app: Application) {
    let effort = start_effort_with(&app, "scan-pick-range", &[], json!({ "architecture": true })).await;
    let (grill, _) = grill_prompt(&effort).await;
    call_tool(&app, &grill, "submit_scan", scan()).await;
    let waiting_point = pending_scan(grill.id).await;

    for pick in [json!(0), json!(3), json!(null)] {
        app.put(format!("/waiting-points/{}", waiting_point.id))
            .json(json!({ "decision": "pick", "pick": pick }))
            .await
            .assert_status(422);
    }

    assert_eq!(
        WaitingPoint::find_or_fail(waiting_point.id).await.unwrap().status,
        "pending"
    );
    assert_eq!(Effort::find_or_fail(effort.id).await.unwrap().title, effort.title);

    let ordinary = start_effort(&app, "pick-not-scan", &[]).await;
    let (ordinary_grill, _) = grill_prompt(&ordinary).await;
    call_tool(
        &app,
        &ordinary_grill,
        "ask_questions",
        json!({ "questions": [{ "title": "Storage", "body": "Where?", "recommendation": "SQLite" }] }),
    )
    .await;
    let round = WaitingPoint::first_where(WaitingPoint::session_id.eq(ordinary_grill.id))
        .await
        .unwrap()
        .unwrap();

    app.put(format!("/waiting-points/{}", round.id))
        .json(json!({ "decision": "pick", "pick": 1 }))
        .await
        .assert_status(422);
    assert_eq!(WaitingPoint::find_or_fail(round.id).await.unwrap().status, "pending");
}

#[laravel::test]
async fn none_of_these_answers_only_a_scan(app: Application) {
    let effort = start_effort(&app, "none-not-scan", &[]).await;
    let (grill, _) = grill_prompt(&effort).await;
    call_tool(
        &app,
        &grill,
        "ask_questions",
        json!({ "questions": [{ "title": "Storage", "body": "Where?", "recommendation": "SQLite" }] }),
    )
    .await;
    let round = WaitingPoint::first_where(WaitingPoint::session_id.eq(grill.id))
        .await
        .unwrap()
        .unwrap();

    app.put(format!("/waiting-points/{}", round.id))
        .json(json!({ "decision": "none", "message": "No." }))
        .await
        .assert_status(422);
    assert_eq!(WaitingPoint::find_or_fail(round.id).await.unwrap().status, "pending");
}

#[laravel::test]
async fn an_effort_cannot_be_started_on_an_unknown_route(app: Application) {
    let repository = repository("unknown-route");
    app.post("/projects")
        .json(json!({ "path": repository.display().to_string() }))
        .await
        .assert_redirect();
    let project = Project::query().first().await.unwrap().unwrap();

    app.post(format!("/projects/{}/efforts", project.id))
        .json(json!({ "title": "Add a greeting", "idea": "Say hello.", "route": "scenic" }))
        .await
        .assert_status(422);

    assert_eq!(Effort::query().count().await.unwrap(), 0);
}

#[laravel::test]
async fn efforts_from_before_routes_are_full(app: Application) {
    let repository = repository("before-routes");
    app.post("/projects")
        .json(json!({ "path": repository.display().to_string() }))
        .await
        .assert_redirect();
    let project = Project::query().first().await.unwrap().unwrap();

    // Written as Loom wrote Efforts before they had a Route: the column's default fills it in.
    let effort = create!(Effort {
        user_id: (User::find_implicit().await.unwrap().id),
        project_id: project.id,
        title: "Old work",
        idea: "",
        slug: "old-work",
        branch: "loom/old-work",
        worktree_path: "",
        stage: stage::TICKETS,
    })
    .await
    .unwrap();

    assert_eq!(effort.route, route::FULL);
}

#[laravel::test]
async fn leaving_grill_by_writing_the_spec_makes_a_quick_effort_full(app: Application) {
    let effort = start_effort(&app, "quick-to-full", &[]).await;
    assert_eq!(effort.route, route::QUICK);
    let grill = session_of(effort.id, kind::GRILL).await;
    session_in_state(grill.id, state::IDLE).await;

    app.get(format!("/efforts/{}", effort.id))
        .await
        .assert_inertia()
        .equals("effort.next.alternative.stage", stage::SPEC);

    advance(&app, &effort, stage::SPEC).await;

    assert_eq!(Effort::find_or_fail(effort.id).await.unwrap().route, route::FULL);
    session_in_state(grill.id, state::IDLE).await;
    assert_eq!(last_message_to(grill.id).await, "/loom:to-spec");
}

#[laravel::test]
async fn in_grill_both_moves_are_offered_and_the_route_decides_which_is_primary(app: Application) {
    let quick = start_effort(&app, "moves-quick", &[]).await;
    let full = start_effort_with(&app, "moves-full", &[], json!({ "route": "full" })).await;

    for effort in [&quick, &full] {
        session_in_state(session_of(effort.id, kind::GRILL).await.id, state::IDLE).await;
    }

    app.get(format!("/efforts/{}", quick.id))
        .await
        .assert_inertia()
        .equals("effort.next.stage", stage::IMPLEMENT)
        .equals("effort.next.label", "Implement now")
        .equals("effort.next.alternative.stage", stage::SPEC)
        .equals("effort.next.model", Value::Null);
    app.get(format!("/efforts/{}", full.id))
        .await
        .assert_inertia()
        .equals("effort.next.stage", stage::SPEC)
        .equals("effort.next.alternative.stage", stage::IMPLEMENT)
        .equals("effort.next.alternative.label", "Implement now");
}

#[laravel::test]
async fn the_grill_sessions_recommended_route_is_shown_next_to_the_moves(app: Application) {
    let effort = start_effort(&app, "recommend", &[]).await;
    let grill = session_of(effort.id, kind::GRILL).await;
    session_in_state(grill.id, state::IDLE).await;

    let refused = call_tool(
        &app,
        &grill,
        "recommend_route",
        json!({ "route": "scenic", "reason": "Why not." }),
    )
    .await;
    assert_eq!(refused["isError"], true, "{refused}");

    let taken = call_tool(
        &app,
        &grill,
        "recommend_route",
        json!({ "route": "full", "reason": "It touches three subsystems." }),
    )
    .await;
    assert_eq!(taken["isError"], false, "{taken}");

    app.get(format!("/efforts/{}", effort.id))
        .await
        .assert_inertia()
        .equals("effort.recommended_route", route::FULL)
        .equals("effort.route_reason", "It touches three subsystems.");
}

/// Leaves Grill by implementing at once, and waits for the Grill Session to take the work.
async fn implementing_in_grill(app: &Application, effort: &Effort) -> Session {
    let grill = session_of(effort.id, kind::GRILL).await;
    session_in_state(grill.id, state::IDLE).await;
    advance(app, effort, stage::IMPLEMENT).await;
    session_in_state(grill.id, state::IDLE).await;

    grill
}

#[laravel::test]
async fn implementing_a_full_effort_from_grill_makes_it_quick_and_builds_it_in_the_grill_session(app: Application) {
    let effort = start_effort_with(&app, "implement-now", &[], json!({ "route": "full" })).await;
    let grill = session_of(effort.id, kind::GRILL).await;
    assert_eq!(grill.permission_mode, "default");

    implementing_in_grill(&app, &effort).await;

    let effort = Effort::find_or_fail(effort.id).await.unwrap();
    assert_eq!(effort.route, route::QUICK);
    assert_eq!(effort.stage, stage::IMPLEMENT);

    let prompt = last_message_to(grill.id).await;
    assert!(prompt.starts_with("/loom:implement "), "{prompt}");
    assert!(prompt.contains("the design we agreed above"), "{prompt}");
    assert!(prompt.contains(&effort.branch), "{prompt}");

    assert_eq!(
        Session::find_or_fail(grill.id).await.unwrap().permission_mode,
        "auto",
        "the Grill Session runs at the Implement Stage's permission mode"
    );
    app.post(format!("/sessions/{}/messages", grill.id))
        .json(json!({ "text": "which permission mode" }))
        .await
        .assert_redirect();
    eventually("Claude Code to say its permission mode", async || {
        transcript(grill.id)
            .await
            .iter()
            .any(|event| event.data["text"] == "in auto mode")
            .then_some(())
    })
    .await;

    assert_eq!(
        Session::query()
            .filter(Session::effort_id.eq(effort.id))
            .count()
            .await
            .unwrap(),
        1,
        "the Grill Session builds the work: no other Session starts"
    );
    assert_eq!(
        Ticket::query()
            .filter(Ticket::effort_id.eq(effort.id))
            .count()
            .await
            .unwrap(),
        0
    );
    assert_eq!(
        Draft::query()
            .filter(Draft::effort_id.eq(effort.id))
            .count()
            .await
            .unwrap(),
        0
    );
}

#[laravel::test]
async fn a_grill_session_may_not_finish_work_it_was_not_asked_to_build(app: Application) {
    let effort = start_effort(&app, "finish-in-grill", &[]).await;
    let grill = session_of(effort.id, kind::GRILL).await;
    session_in_state(grill.id, state::IDLE).await;

    let refused = call_tool(&app, &grill, "finish_work", json!({ "summary": "Done." })).await;

    assert_eq!(refused["isError"], true, "{refused}");
    assert_eq!(Effort::find_or_fail(effort.id).await.unwrap().summary, None);
}

#[laravel::test]
async fn a_quick_effort_finishes_with_its_bump_and_summary_and_moves_on_to_review(app: Application) {
    let effort = start_effort(&app, "quick-finish", &[VERSIONED]).await;
    let grill = implementing_in_grill(&app, &effort).await;

    app.get(format!("/efforts/{}", effort.id))
        .await
        .assert_inertia()
        .equals("effort.next.stage", stage::REVIEW)
        .equals("effort.next.blocked", "Claude Code hasn't finished the work yet.");

    commit_file(&effort.worktree_path, "greeting.txt", "Hello!");

    let unbumped = call_tool(&app, &grill, "finish_work", json!({ "summary": "A greeting." })).await;
    assert_eq!(unbumped["isError"], true, "a versioned Project needs a Bump");
    assert!(unbumped.to_string().contains("bump"), "{unbumped}");

    let unreasoned = call_tool(
        &app,
        &grill,
        "finish_work",
        json!({ "summary": "A greeting.", "bump": "minor" }),
    )
    .await;
    assert_eq!(unreasoned["isError"], true, "a Bump needs its reason");

    std::fs::write(Path::new(&effort.worktree_path).join("stray.txt"), "left over").unwrap();
    let dirty = call_tool(
        &app,
        &grill,
        "finish_work",
        json!({ "summary": "A greeting.", "bump": "minor", "bump_reason": "A new feature." }),
    )
    .await;
    assert_eq!(dirty["isError"], true, "uncommitted work is refused");
    assert!(dirty.to_string().contains("stray.txt"), "{dirty}");
    std::fs::remove_file(Path::new(&effort.worktree_path).join("stray.txt")).unwrap();

    assert_eq!(Effort::find_or_fail(effort.id).await.unwrap().summary, None);

    let taken = call_tool(
        &app,
        &grill,
        "finish_work",
        json!({
            "summary": "We agreed on a greeting file, and it is there.",
            "bump": "minor",
            "bump_reason": "A new feature.",
        }),
    )
    .await;
    assert_eq!(taken["isError"], false, "{taken}");

    let finished = Effort::find_or_fail(effort.id).await.unwrap();
    assert_eq!(
        finished.summary.as_deref(),
        Some("We agreed on a greeting file, and it is there.")
    );
    assert_eq!(finished.bump.as_deref(), Some("minor"));
    assert_eq!(finished.bump_reason.as_deref(), Some("A new feature."));
    assert_eq!(GateRun::query().count().await.unwrap(), 0, "no Ticket Gates run");

    session_in_state(grill.id, state::IDLE).await;
    app.get(format!("/efforts/{}", effort.id))
        .await
        .assert_inertia()
        .equals("effort.next.stage", stage::REVIEW)
        .equals("effort.next.blocked", Value::Null)
        .equals("effort.summary", "We agreed on a greeting file, and it is there.");

    advance(&app, &effort, stage::REVIEW).await;
    session_of(effort.id, kind::REVIEW).await;
}

#[laravel::test]
async fn a_quick_effort_in_an_unversioned_project_finishes_without_a_bump(app: Application) {
    let effort = start_effort(&app, "quick-unversioned", &[]).await;
    let grill = implementing_in_grill(&app, &effort).await;

    let taken = call_tool(&app, &grill, "finish_work", json!({ "summary": "Nothing to build." })).await;

    assert_eq!(taken["isError"], false, "{taken}");
    assert_eq!(Effort::find_or_fail(effort.id).await.unwrap().bump, None);
}

const AGREED: &str = "We agree on a greeting file.";
const BUILT: &str = "We agreed on a greeting file, and it is there.";

/// Grills a Quick Effort to an agreed design, which the Grill Session then builds and finishes.
async fn built_in_grill(app: &Application, name: &str, loom_files: &[(&str, &str)]) -> Effort {
    let effort = start_effort(app, name, loom_files).await;
    let grill = session_of(effort.id, kind::GRILL).await;
    session_in_state(grill.id, state::IDLE).await;

    // The fake Claude Code echoes it, so the Grill closes on the design agreed.
    app.post(format!("/sessions/{}/messages", grill.id))
        .json(json!({ "text": AGREED }))
        .await
        .assert_redirect();
    eventually("the Grill's closing message", async || {
        transcript(grill.id)
            .await
            .iter()
            .any(|event| event.kind == "assistant_text" && event.data["text"] == format!("echo: {AGREED}"))
            .then_some(())
    })
    .await;

    implementing_in_grill(app, &effort).await;
    commit_file(&effort.worktree_path, "greeting.txt", "Hello!\n");
    let taken = call_tool(app, &grill, "finish_work", json!({ "summary": BUILT })).await;
    assert_eq!(taken["isError"], false, "{taken}");
    session_in_state(grill.id, state::IDLE).await;

    Effort::find_or_fail(effort.id).await.unwrap()
}

#[laravel::test]
async fn a_quick_efforts_review_carries_its_summary_and_the_design_agreed_in_grill(app: Application) {
    let effort = built_in_grill(&app, "quick-review", &[]).await;

    advance(&app, &effort, stage::REVIEW).await;
    let reviewer = session_of(effort.id, kind::REVIEW).await;
    let prompt = transcript(reviewer.id).await[0].data["text"]
        .as_str()
        .unwrap()
        .to_owned();

    assert!(prompt.starts_with("/loom:code-review "), "{prompt}");
    assert!(prompt.contains(&format!("echo: {AGREED}")), "{prompt}");
    assert!(prompt.contains(BUILT), "{prompt}");
    assert!(!prompt.contains("# Spec"), "{prompt}");
    assert!(!prompt.contains("# Tickets"), "{prompt}");
}

#[laravel::test]
async fn a_quick_effort_is_fixed_gated_and_merged_like_a_full_one_and_writes_nothing_to_the_local_tracker(
    app: Application,
) {
    let effort = built_in_grill(
        &app,
        "quick-merge",
        &[
            ("config.yaml", "base_branch: main\n"),
            ("gates/final.yaml", "when: merge\nrun: git --version\n"),
        ],
    )
    .await;

    app.put(format!("/efforts/{}/bump", effort.id))
        .json(json!({ "bump": "minor" }))
        .await
        .assert_redirect();

    advance(&app, &effort, stage::REVIEW).await;
    let reviewer = session_of(effort.id, kind::REVIEW).await;
    session_in_state(reviewer.id, state::IDLE).await;
    call_tool(
        &app,
        &reviewer,
        "submit_review",
        json!({ "summary": "One thing.", "findings": [
            { "axis": "spec", "severity": "important", "title": "No farewell", "detail": "The design has one." },
        ] }),
    )
    .await;

    app.post(format!("/efforts/{}/fixes", effort.id))
        .json(json!({ "source": "review" }))
        .await
        .assert_redirect();
    let fixer = session_of(effort.id, kind::FIX).await;
    session_in_state(fixer.id, state::IDLE).await;
    let fix_prompt = transcript(fixer.id).await[0].data["text"].as_str().unwrap().to_owned();
    assert!(fix_prompt.contains("No farewell"), "{fix_prompt}");
    assert!(fix_prompt.contains(BUILT), "{fix_prompt}");

    commit_file(&effort.worktree_path, "farewell.txt", "Bye!\n");
    call_tool(&app, &fixer, "finish_work", json!({ "summary": "Added the farewell." })).await;
    assert!(Effort::find_or_fail(effort.id).await.unwrap().review_fixed);

    advance(&app, &effort, stage::GATES).await;
    eventually("the Merge Gate to pass", async || {
        GateRun::first_where(GateRun::trigger.eq("merge") & GateRun::status.eq("passed"))
            .await
            .unwrap()
    })
    .await;
    settled(effort.id).await;

    advance(&app, &effort, stage::MERGE).await;
    let writer = session_of(effort.id, kind::PR).await;
    let prompt = transcript(writer.id).await[0].data["text"].as_str().unwrap().to_owned();
    assert!(prompt.contains("merge commit message"), "{prompt}");
    assert!(prompt.contains(BUILT), "{prompt}");
    assert!(!prompt.contains("# Spec"), "{prompt}");
    session_in_state(writer.id, state::IDLE).await;
    call_tool(
        &app,
        &writer,
        "submit_pr_body",
        json!({ "title": "Greet the user", "body": "Says hello, and bye." }),
    )
    .await;

    app.post(format!("/efforts/{}/merge", effort.id))
        .await
        .assert_redirect();
    let merged = settled(effort.id).await;
    assert_eq!(merged.error, None);
    assert_eq!(merged.stage, stage::DONE);

    let project = Project::find_or_fail(effort.project_id).await.unwrap();
    let checkout = Path::new(&project.path);
    assert!(checkout.join("greeting.txt").exists());
    assert!(checkout.join("farewell.txt").exists());
    assert_eq!(
        git(checkout, &["log", "-1", "--format=%B"]),
        "Greet the user\n\nSays hello, and bye."
    );
    assert_eq!(merged.bump.as_deref(), Some("minor"));
    app.put(format!("/efforts/{}/bump", effort.id))
        .json(json!({ "bump": "major" }))
        .await;
    assert_eq!(
        Effort::find_or_fail(effort.id).await.unwrap().bump.as_deref(),
        Some("minor"),
        "a merged Effort's Bump is settled"
    );
    assert!(!checkout.join("docs").exists(), "the Local Tracker wrote nothing");
    assert_eq!(
        git(checkout, &["log", "--format=%s", "--", "docs"]),
        "",
        "no Tracker commit on the way"
    );
}

const BUG_REPORT: &str = "## What's broken\n\nThe greeting is empty.\n\n## Steps to reproduce\n\n1. Open the app.\n\n## Expected\n\nHello!\n\n## Actual\n\nNothing.";
const DIAGNOSED: &str = "The greeting file was never written. Proven by the regression test, which now passes.";

async fn start_bug(app: &Application, name: &str, loom_files: &[(&str, &str)]) -> Effort {
    start_effort_with(app, name, loom_files, json!({ "route": "bug", "idea": BUG_REPORT })).await
}

#[laravel::test]
async fn a_bug_effort_starts_in_diagnose_with_a_diagnose_session_on_its_bug_report(app: Application) {
    let effort = start_bug(&app, "bug-start", &[]).await;

    assert_eq!(effort.route, route::BUG);
    assert_eq!(effort.stage, stage::DIAGNOSE);
    assert_eq!(effort.idea, BUG_REPORT);

    let diagnose = session_of(effort.id, kind::DIAGNOSE).await;
    session_in_state(diagnose.id, state::IDLE).await;

    assert_eq!(diagnose.cwd, effort.worktree_path);
    assert_eq!(diagnose.permission_mode, "auto", "the Diagnose Stage's permission mode");
    let prompt = transcript(diagnose.id).await[0].data["text"]
        .as_str()
        .unwrap()
        .to_owned();
    assert!(
        prompt.starts_with(&format!("/loom:diagnosing-bugs Add a greeting\n\n{BUG_REPORT}")),
        "{prompt}"
    );
    assert!(prompt.contains(&effort.branch), "{prompt}");
    assert_eq!(
        Session::query()
            .filter(Session::effort_id.eq(effort.id) & Session::kind.eq(kind::GRILL))
            .count()
            .await
            .unwrap(),
        0,
        "a Bug Effort is never grilled"
    );

    app.get(format!("/efforts/{}", effort.id))
        .await
        .assert_inertia()
        .equals("effort.route", route::BUG)
        .equals("effort.stages", json!(["diagnose", "review", "gates", "merge", "done"]))
        .equals("effort.next.stage", stage::REVIEW)
        .equals("effort.next.alternative", Value::Null)
        .equals("effort.next.blocked", "Claude Code hasn't finished the diagnosis yet.");
}

#[laravel::test]
async fn the_diagnose_stage_follows_the_project_configs_stages_diagnose(app: Application) {
    let effort = start_bug(
        &app,
        "bug-config",
        &[(
            "config.yaml",
            "stages:\n  diagnose:\n    skill: house:debugging\n    permission_mode: acceptEdits\n",
        )],
    )
    .await;

    let diagnose = session_of(effort.id, kind::DIAGNOSE).await;
    session_in_state(diagnose.id, state::IDLE).await;

    assert_eq!(diagnose.permission_mode, "acceptEdits");
    let prompt = transcript(diagnose.id).await[0].data["text"]
        .as_str()
        .unwrap()
        .to_owned();
    assert!(prompt.starts_with("/house:debugging "), "{prompt}");
}

#[laravel::test]
async fn a_diagnose_session_asks_questions_and_finishes_with_its_bump_and_summary(app: Application) {
    let effort = start_bug(&app, "bug-finish", &[VERSIONED]).await;
    let diagnose = session_of(effort.id, kind::DIAGNOSE).await;
    session_in_state(diagnose.id, state::IDLE).await;

    let asked = call_tool(
        &app,
        &diagnose,
        "ask_questions",
        json!({ "questions": [
            { "title": "Hypotheses", "body": "1. The file is never written.\n2. The file is empty.", "recommendation": "Test 1 first." },
        ] }),
    )
    .await;
    assert_eq!(asked["isError"], false, "{asked}");

    let spec = call_tool(&app, &diagnose, "submit_spec", json!({ "title": "x", "body": "y" })).await;
    assert_eq!(spec["isError"], true, "a Diagnose Session writes no Spec");

    commit_file(&effort.worktree_path, "greeting.txt", "Hello!\n");

    let unbumped = call_tool(&app, &diagnose, "finish_work", json!({ "summary": DIAGNOSED })).await;
    assert_eq!(unbumped["isError"], true, "a versioned Project needs a Bump");
    assert_eq!(Effort::find_or_fail(effort.id).await.unwrap().summary, None);

    let taken = call_tool(
        &app,
        &diagnose,
        "finish_work",
        json!({ "summary": DIAGNOSED, "bump": "patch", "bump_reason": "A fix." }),
    )
    .await;
    assert_eq!(taken["isError"], false, "{taken}");

    let finished = Effort::find_or_fail(effort.id).await.unwrap();
    assert_eq!(finished.summary.as_deref(), Some(DIAGNOSED));
    assert_eq!(finished.bump.as_deref(), Some("patch"));
    assert_eq!(finished.bump_reason.as_deref(), Some("A fix."));
    assert_eq!(finished.stage, stage::DIAGNOSE, "only the user moves the Effort on");
    assert_eq!(GateRun::query().count().await.unwrap(), 0, "no Ticket Gates run");

    app.get(format!("/efforts/{}", effort.id))
        .await
        .assert_inertia()
        .equals("effort.next.stage", stage::REVIEW)
        .equals("effort.next.blocked", Value::Null);
}

/// Diagnoses a Bug Effort and fixes it with a commit, as its Diagnose Session would.
async fn diagnosed(app: &Application, name: &str) -> Effort {
    let effort = start_bug(app, name, &[]).await;
    let diagnose = session_of(effort.id, kind::DIAGNOSE).await;
    session_in_state(diagnose.id, state::IDLE).await;
    commit_file(&effort.worktree_path, "greeting.txt", "Hello!\n");
    let taken = call_tool(app, &diagnose, "finish_work", json!({ "summary": DIAGNOSED })).await;
    assert_eq!(taken["isError"], false, "{taken}");
    session_in_state(diagnose.id, state::IDLE).await;

    Effort::find_or_fail(effort.id).await.unwrap()
}

#[laravel::test]
async fn a_bug_efforts_review_carries_its_bug_report_and_the_diagnose_summary(app: Application) {
    let effort = diagnosed(&app, "bug-review").await;

    advance(&app, &effort, stage::REVIEW).await;
    let reviewer = session_of(effort.id, kind::REVIEW).await;
    let prompt = transcript(reviewer.id).await[0].data["text"]
        .as_str()
        .unwrap()
        .to_owned();

    assert!(prompt.starts_with("/loom:code-review "), "{prompt}");
    assert!(prompt.contains(BUG_REPORT), "{prompt}");
    assert!(prompt.contains(DIAGNOSED), "{prompt}");
    assert!(!prompt.contains("# Spec"), "{prompt}");
    assert!(!prompt.contains("# Tickets"), "{prompt}");
}

/// Asks to move the Effort to `to`, and returns the error Loom flashed.
async fn refused_move(app: &Application, effort: &Effort, to: &str) -> String {
    let response = app
        .post(format!("/efforts/{}/advance", effort.id))
        .header("Referer", format!("/efforts/{}", effort.id))
        .json(json!({ "stage": to }))
        .follow_redirects()
        .await;
    response.assert_ok();

    response.assert_inertia().page().flash["error"]
        .as_str()
        .unwrap_or_default()
        .to_owned()
}

#[laravel::test]
async fn a_bug_effort_is_refused_every_move_off_its_route(app: Application) {
    let effort = diagnosed(&app, "bug-off-route").await;

    for off_route in [stage::GRILL, stage::SPEC, stage::TICKETS, stage::IMPLEMENT] {
        let error = refused_move(&app, &effort, off_route).await;
        assert!(
            error.contains("Bug Effort never changes its Route"),
            "{off_route}: {error}"
        );

        let unmoved = Effort::find_or_fail(effort.id).await.unwrap();
        assert_eq!(
            (unmoved.stage.as_str(), unmoved.route.as_str()),
            (stage::DIAGNOSE, route::BUG)
        );
    }

    advance(&app, &effort, stage::REVIEW).await;

    let error = refused_move(&app, &effort, stage::IMPLEMENT).await;
    assert!(error.contains("Bug Effort never changes its Route"), "{error}");
    assert_eq!(Effort::find_or_fail(effort.id).await.unwrap().route, route::BUG);
}

#[laravel::test]
async fn the_effort_page_shows_each_sessions_change(app: Application) {
    let effort = start_effort(&app, "session-change", &[]).await;
    let grill = session_of(effort.id, kind::GRILL).await;
    session_in_state(grill.id, state::IDLE).await;

    app.post(format!("/sessions/{}/messages", grill.id))
        .json(json!({ "text": "write the notes" }))
        .await
        .assert_redirect();
    session_in_state(grill.id, state::IDLE).await;

    app.get(format!("/efforts/{}", effort.id))
        .await
        .assert_inertia()
        .equals("sessions.0.details.branch", &effort.branch)
        .equals("sessions.0.changes.kept", true)
        .equals(
            "sessions.0.changes.files",
            json!([{ "path": "notes.txt", "status": "added", "added": 3, "removed": 0, "too_large": false }]),
        );
}

#[laravel::test]
async fn a_spec_is_drafted_sent_back_and_approved(app: Application) {
    let effort = start_effort(&app, "spec", &[]).await;
    let grill = session_of(effort.id, kind::GRILL).await;
    session_in_state(grill.id, state::IDLE).await;

    let early = call_tool(
        &app,
        &grill,
        "submit_spec",
        json!({ "title": "Greeting", "body": "Too soon." }),
    )
    .await;
    assert_eq!(
        early["isError"], true,
        "only the user moves an Effort to its Spec Stage"
    );

    advance(&app, &effort, stage::SPEC).await;
    session_in_state(grill.id, state::IDLE).await;
    assert_eq!(last_message_to(grill.id).await, "/loom:to-spec");

    call_tool(
        &app,
        &grill,
        "submit_spec",
        json!({ "title": "Greeting", "body": "First try." }),
    )
    .await;
    let first = pending_draft(effort.id, "spec").await;

    app.put(format!("/drafts/{}", first.id))
        .json(json!({ "decision": "request_changes" }))
        .await
        .assert_invalid(&["feedback"]);
    app.put(format!("/drafts/{}", first.id))
        .json(json!({ "decision": "request_changes", "feedback": "Name the user stories." }))
        .await
        .assert_redirect();

    assert!(last_message_to(grill.id).await.contains("Name the user stories."));
    assert!(
        !Path::new(&effort.worktree_path).join("docs").exists(),
        "a Spec sent back is published"
    );
    session_in_state(grill.id, state::IDLE).await;

    call_tool(
        &app,
        &grill,
        "submit_spec",
        json!({ "title": "Greeting", "body": "Second try." }),
    )
    .await;
    let second = pending_draft(effort.id, "spec").await;
    app.put(format!("/drafts/{}", second.id))
        .json(json!({ "decision": "approve" }))
        .await
        .assert_redirect();

    let effort = settled(effort.id).await;

    assert_eq!(effort.spec_body.as_deref(), Some("Second try."));
    assert_eq!(effort.spec_issue, None, "the Local Tracker opens no issues");
    assert_eq!(effort.error, None);

    // Without a GitHub origin, the Local Tracker publishes the Spec as a file on the Effort's branch.
    let spec_path = format!("docs/efforts/{}/spec.md", effort.slug);
    assert_eq!(
        on_branch(&effort, &spec_path),
        "---\ntitle: Greeting\nbump: null\nstatus: open\ntickets: []\n---\n\nSecond try.\n"
    );
    let worktree = Path::new(&effort.worktree_path);
    assert_eq!(git(worktree, &["status", "--porcelain"]), "");
    assert_eq!(git(worktree, &["log", "-1", "--format=%an"]), "Loom");
    assert_eq!(
        git(worktree, &["log", "-1", "--format=%s"]),
        "docs: publish the Spec of Greeting"
    );

    app.get(format!("/efforts/{}", effort.id))
        .await
        .assert_inertia()
        .equals("effort.spec.path", spec_path.as_str())
        .equals("effort.spec.issue_url", Value::Null);
}

/// A Local Tracker file, once the Effort's branch has it in the given status.
async fn published_as(effort: &Effort, file: &str, status: &str) -> String {
    eventually(&format!("{file} to be published as {status}"), async || {
        let published = try_on_branch(effort, &["show", &format!("{}:{file}", effort.branch)])? + "\n";

        published
            .contains(&format!(
                "
status: {status}
"
            ))
            .then_some(published)
    })
    .await
}

/// A file as the Effort's branch holds it.
fn on_branch(effort: &Effort, file: &str) -> String {
    let project = std::fs::canonicalize(&effort.worktree_path).unwrap();

    git(&project, &["show", &format!("{}:{file}", effort.branch)]) + "\n"
}

/// What git reads of the Effort's branch, or nothing while Loom is committing to it.
fn try_on_branch(effort: &Effort, arguments: &[&str]) -> Option<String> {
    let project = std::fs::canonicalize(&effort.worktree_path).unwrap();

    try_git(&project, arguments).ok()
}

#[laravel::test]
async fn the_local_tracker_publishes_each_ticket_as_a_file_in_the_configured_docs_folder(app: Application) {
    let effort = start_effort(&app, "local-tickets", &[("config.yaml", "docs_folder: notes/work\n")]).await;

    through_tickets(
        &app,
        &effort,
        json!([
            ticket("Greeting text", &[]),
            {
                "title": "Greeting page: \"hello\"",
                "what_to_build": "Show the greeting.",
                "acceptance_criteria": ["It shows.", "It is polite."],
                "blocked_by": [1],
                "size": "S",
            }
        ]),
    )
    .await;
    let effort = Effort::find_or_fail(effort.id).await.unwrap();
    assert_eq!(effort.error, None);

    let folder = format!("notes/work/{}", effort.slug);
    assert_eq!(
        on_branch(&effort, &format!("{folder}/spec.md")),
        "---\ntitle: Greeting\nbump: null\nstatus: open\ntickets:\n- 01-greeting-text.md\n- 02-greeting-page-hello.md\n---\n\n\
         ## Problem Statement\n\nNo greeting.\n"
    );
    assert_eq!(
        on_branch(&effort, &format!("{folder}/tickets/01-greeting-text.md")),
        "---\nnumber: 1\ntitle: Greeting text\nstatus: pending\nsize: M\nblocked_by: []\n---\n\n\
         ## What to build\n\nBuild Greeting text.\n\n## Acceptance criteria\n\n- [ ] It works.\n"
    );
    assert_eq!(
        on_branch(&effort, &format!("{folder}/tickets/02-greeting-page-hello.md")),
        "---\nnumber: 2\ntitle: \"Greeting page: \\\"hello\\\"\"\nstatus: pending\nsize: S\nblocked_by:\n- 1\n---\n\n\
         ## What to build\n\nShow the greeting.\n\n## Acceptance criteria\n\n- [ ] It shows.\n- [ ] It is polite.\n"
    );

    let worktree = Path::new(&effort.worktree_path);
    assert_eq!(git(worktree, &["status", "--porcelain"]), "");
    assert_eq!(
        git(worktree, &["log", "-1", "--format=%an %s"]),
        "Loom docs: publish the Tickets of Greeting"
    );

    app.get(format!("/efforts/{}", effort.id))
        .await
        .assert_inertia()
        .equals(
            "tickets.0.path",
            format!("{folder}/tickets/01-greeting-text.md").as_str(),
        )
        .equals(
            "tickets.1.path",
            format!("{folder}/tickets/02-greeting-page-hello.md").as_str(),
        )
        .equals("tickets.1.issue_url", Value::Null);
}

#[laravel::test]
async fn sending_a_tickets_draft_back_publishes_nothing(app: Application) {
    let effort = start_effort(&app, "tickets-back", &[]).await;
    let grill = session_of(effort.id, kind::GRILL).await;
    session_in_state(grill.id, state::IDLE).await;
    advance(&app, &effort, stage::SPEC).await;
    session_in_state(grill.id, state::IDLE).await;
    call_tool(
        &app,
        &grill,
        "submit_spec",
        json!({ "title": "Greeting", "body": "Spec." }),
    )
    .await;
    let draft = pending_draft(effort.id, "spec").await;
    app.put(format!("/drafts/{}", draft.id))
        .json(json!({ "decision": "approve" }))
        .await
        .assert_redirect();
    settled(effort.id).await;
    advance(&app, &effort, stage::TICKETS).await;
    let slicer = session_of(effort.id, kind::TICKETS).await;
    session_in_state(slicer.id, state::IDLE).await;
    let head = git(Path::new(&effort.worktree_path), &["rev-parse", "HEAD"]);

    call_tool(
        &app,
        &slicer,
        "submit_tickets",
        json!({ "tickets": [ticket("Only", &[])] }),
    )
    .await;
    let draft = pending_draft(effort.id, "tickets").await;
    app.put(format!("/drafts/{}", draft.id))
        .json(json!({ "decision": "request_changes", "feedback": "Split it." }))
        .await
        .assert_redirect();

    assert!(last_message_to(slicer.id).await.contains("Split it."));
    assert_eq!(git(Path::new(&effort.worktree_path), &["rev-parse", "HEAD"]), head);
    assert_eq!(
        Ticket::query()
            .filter(Ticket::effort_id.eq(effort.id))
            .count()
            .await
            .unwrap(),
        0
    );
}

#[laravel::test]
async fn tickets_must_list_their_blockers_first(app: Application) {
    let effort = start_effort(&app, "order", &[]).await;
    let grill = session_of(effort.id, kind::GRILL).await;
    session_in_state(grill.id, state::IDLE).await;
    advance(&app, &effort, stage::SPEC).await;
    session_in_state(grill.id, state::IDLE).await;
    call_tool(
        &app,
        &grill,
        "submit_spec",
        json!({ "title": "Greeting", "body": "Spec." }),
    )
    .await;
    let draft = pending_draft(effort.id, "spec").await;
    app.put(format!("/drafts/{}", draft.id))
        .json(json!({ "decision": "approve" }))
        .await
        .assert_redirect();
    settled(effort.id).await;
    advance(&app, &effort, stage::TICKETS).await;

    let slicer = session_of(effort.id, kind::TICKETS).await;
    assert!(
        transcript(slicer.id).await[0].data["text"]
            .as_str()
            .unwrap()
            .contains("# Spec: Greeting")
    );

    let refused = call_tool(
        &app,
        &slicer,
        "submit_tickets",
        json!({ "tickets": [ticket("First", &[2]), ticket("Second", &[])] }),
    )
    .await;

    assert_eq!(refused["isError"], true);
    assert!(
        refused["content"][0]["text"]
            .as_str()
            .unwrap()
            .contains("blockers come first")
    );
}

const TICKET_FILES: [&str; 3] = ["01-greeting-text.md", "02-greeting-page.md", "03-docs.md"];

#[laravel::test]
async fn tickets_run_in_parallel_and_join_the_efforts_branch_one_at_a_time(app: Application) {
    let effort = start_effort(
        &app,
        "implement",
        &[
            ("config.yaml", "base_branch: main\nparallel_tickets: 2\n"),
            ("gates/versions.yaml", "when: ticket\nrun: git --version\n"),
            ("gates/final.yaml", "when: merge\nrun: git --version\n"),
        ],
    )
    .await;

    through_tickets(
        &app,
        &effort,
        json!([
            ticket("Greeting text", &[]),
            ticket("Greeting page", &[1]),
            ticket("Docs", &[])
        ]),
    )
    .await;
    advance(&app, &effort, stage::IMPLEMENT).await;

    // Two may run at once: the first, and the third, which nothing blocks. The fake Claude Code
    // ends its turn without finishing, so both wait for the user.
    let first = ticket_in_state(effort.id, 1, ticket_state::STUCK).await;
    let third = ticket_in_state(effort.id, 3, ticket_state::STUCK).await;
    assert_eq!(
        ticket_in_state(effort.id, 2, ticket_state::PENDING).await.session_id,
        None
    );

    let first_prompt = transcript(first.session_id.unwrap()).await[0].data["text"]
        .as_str()
        .unwrap()
        .to_owned();
    assert!(
        first_prompt.starts_with("/loom:implement Ticket 1 of 3: Greeting text"),
        "{first_prompt}"
    );
    app.get(format!("/sessions/{}", first.session_id.unwrap()))
        .await
        .assert_inertia()
        .equals("details.branch", first.branch.as_deref().unwrap());
    assert_eq!(
        Session::find_or_fail(first.session_id.unwrap())
            .await
            .unwrap()
            .permission_mode,
        "auto"
    );

    // Uncommitted work is sent back.
    let first_worktree = first.worktree_path.clone().unwrap();
    std::fs::write(Path::new(&first_worktree).join("greeting.txt"), "hello\n").unwrap();
    finish_work(&app, &first).await;
    eventually("the Ticket to be sent back", async || {
        last_message_to(first.session_id.unwrap())
            .await
            .contains("uncommitted changes")
            .then_some(())
    })
    .await;

    commit_file(&first_worktree, "greeting.txt", "hello\n");
    finish_work(&app, &first).await;
    ticket_in_state(effort.id, 1, ticket_state::DONE).await;

    assert!(
        Path::new(&effort.worktree_path).join("greeting.txt").exists(),
        "the Ticket joined the Effort's branch"
    );
    eventually("the finished Ticket's Worktree to be removed", async || {
        (!Path::new(&first_worktree).exists()).then_some(())
    })
    .await;
    assert_eq!(
        session_in_state(first.session_id.unwrap(), state::ENDED).await.state,
        state::ENDED
    );

    // Its blocker done, the second Ticket starts, cut from the Effort's branch as it now is.
    let second = ticket_in_state(effort.id, 2, ticket_state::STUCK).await;
    assert!(
        Path::new(&second.worktree_path.clone().unwrap())
            .join("greeting.txt")
            .exists()
    );

    // The third Ticket was cut before the first landed and touches the same file.
    let third_worktree = third.worktree_path.clone().unwrap();
    commit_file(&third_worktree, "greeting.txt", "hi\n");
    finish_work(&app, &third).await;
    eventually("the conflict to be sent back", async || {
        last_message_to(third.session_id.unwrap())
            .await
            .contains("they conflict with yours")
            .then_some(())
    })
    .await;
    assert_eq!(
        git(Path::new(&third_worktree), &["status", "--porcelain"]),
        "",
        "the failed merge was undone"
    );

    let _ = std::process::Command::new("git")
        .args(["merge", &effort.branch])
        .current_dir(&third_worktree)
        .output();
    commit_file(&third_worktree, "greeting.txt", "hello and hi\n");
    finish_work(&app, &third).await;
    ticket_in_state(effort.id, 3, ticket_state::DONE).await;

    commit_file(&second.worktree_path.clone().unwrap(), "page.txt", "page\n");
    finish_work(&app, &second).await;
    ticket_in_state(effort.id, 2, ticket_state::DONE).await;

    let merged = std::fs::read_to_string(Path::new(&effort.worktree_path).join("greeting.txt")).unwrap();
    assert_eq!(merged, "hello and hi\n");
    assert!(Path::new(&effort.worktree_path).join("page.txt").exists());

    // Each Ticket's file followed it on the Effort's branch, and Loom's commits there never got in
    // the way of a Ticket joining it.
    for file in TICKET_FILES {
        let path = format!("docs/efforts/{}/tickets/{file}", effort.slug);
        let published = published_as(&effort, &path, "done").await;
        assert!(published.contains("- [x] It works."), "{published}");
    }

    let ticket_runs = GateRun::query()
        .filter(GateRun::trigger.eq("ticket"))
        .get()
        .await
        .unwrap();
    assert_eq!(ticket_runs.len(), 3, "each Ticket passed its Gate once before merging");
    assert!(ticket_runs.iter().all(|run| run.status == "passed"));

    // Review, fixes and the Merge Gates.
    advance(&app, &effort, stage::REVIEW).await;
    let reviewer = session_of(effort.id, kind::REVIEW).await;
    session_in_state(reviewer.id, state::IDLE).await;
    call_tool(
        &app,
        &reviewer,
        "submit_review",
        json!({ "summary": "One thing.", "findings": [
            { "axis": "spec", "severity": "important", "title": "No farewell", "detail": "The Spec asks for one." },
        ] }),
    )
    .await;

    app.post(format!("/efforts/{}/fixes", effort.id))
        .json(json!({ "source": "review" }))
        .await
        .assert_redirect();
    let fixer = session_of(effort.id, kind::FIX).await;
    session_in_state(fixer.id, state::IDLE).await;
    assert!(
        transcript(fixer.id).await[0].data["text"]
            .as_str()
            .unwrap()
            .contains("No farewell")
    );

    commit_file(&effort.worktree_path, "farewell.txt", "bye\n");
    call_tool(&app, &fixer, "finish_work", json!({ "summary": "Added the farewell." })).await;
    assert!(Effort::find_or_fail(effort.id).await.unwrap().review_fixed);

    advance(&app, &effort, stage::GATES).await;
    eventually("the Merge Gate to pass", async || {
        GateRun::first_where(GateRun::trigger.eq("merge") & GateRun::status.eq("passed"))
            .await
            .unwrap()
    })
    .await;
    settled(effort.id).await;

    // Without a GitHub origin the Project merges locally, into its own checkout.
    app.get(format!("/efforts/{}", effort.id))
        .await
        .assert_inertia()
        .component("Efforts/Show")
        .equals("effort.next.stage", "merge")
        .equals("effort.next.blocked", Value::Null)
        .equals("project.merge_via", "local")
        .has_count("tickets", 3);

    advance(&app, &effort, stage::MERGE).await;
    let writer = session_of(effort.id, kind::PR).await;
    let prompt = transcript(writer.id).await[0].data["text"].as_str().unwrap().to_owned();
    assert!(prompt.contains("merge commit message"), "{prompt}");
    assert!(!prompt.contains("pull request"), "{prompt}");
    session_in_state(writer.id, state::IDLE).await;
    call_tool(
        &app,
        &writer,
        "submit_pr_body",
        json!({ "title": "Greet the user", "body": "Says hello, and bye." }),
    )
    .await;

    app.post(format!("/efforts/{}/merge", effort.id))
        .await
        .assert_redirect();
    let merged = settled(effort.id).await;
    assert_eq!(merged.error, None);
    assert_eq!(merged.stage, stage::DONE);

    let project = Project::find_or_fail(effort.project_id).await.unwrap();
    let checkout = Path::new(&project.path);
    assert_eq!(
        std::fs::read_to_string(checkout.join("greeting.txt")).unwrap(),
        "hello and hi\n"
    );
    assert!(checkout.join("farewell.txt").exists());
    let landed = checkout.join("docs/efforts").join(&effort.slug);
    let spec = std::fs::read_to_string(landed.join("spec.md")).unwrap();
    assert!(spec.contains("\nstatus: merged\n"), "{spec}");
    for file in TICKET_FILES {
        let published = std::fs::read_to_string(landed.join("tickets").join(file)).unwrap();
        assert!(published.contains("\nstatus: done\n"), "{published}");
        assert!(published.contains("- [x] It works."), "{published}");
    }
    assert_eq!(
        git(checkout, &["log", "-1", "--format=%B"]),
        "Greet the user\n\nSays hello, and bye."
    );
    assert_eq!(
        git(checkout, &["log", "-1", "--format=%P"]).split(' ').count(),
        2,
        "a merge commit"
    );
    assert!(!Path::new(&effort.worktree_path).exists());
    assert_eq!(git(checkout, &["branch", "--list", "loom/*"]), "");
    assert_eq!(
        Session::query()
            .filter(Session::effort_id.eq(effort.id) & Session::state.ne(state::ENDED))
            .count()
            .await
            .unwrap(),
        0
    );

    let (patch, _) = patch_and_files(app.get(format!("/efforts/{}/change", effort.id)).await.json());
    assert!(patch.contains("+++ b/farewell.txt"), "{patch}");
    assert!(merged.frozen_patch.is_some());
}

/// A file's contents as committed on the Effort's branch, trimmed, if it is there.
fn committed_contents(effort: &Effort, file: &str) -> Option<String> {
    let worktree = Path::new(&effort.worktree_path);
    let listed = git(worktree, &["ls-tree", "--name-only", &effort.branch, "--", file]);

    (!listed.is_empty()).then(|| git(worktree, &["show", &format!("{}:{file}", effort.branch)]))
}

#[laravel::test]
async fn the_documents_the_grill_left_uncommitted_go_with_every_ticket_and_a_ticket_may_edit_them_again(
    app: Application,
) {
    let effort = start_effort(
        &app,
        "grill-documents",
        &[("config.yaml", "base_branch: main\nparallel_tickets: 2\n")],
    )
    .await;
    let worktree = Path::new(&effort.worktree_path);
    commit_file(
        &effort.worktree_path,
        "GLOSSARY.md",
        "# Glossary\n\n**Account**: who signs in.\n",
    );

    // The Grill sharpens the glossary and the Spec records a decision, and neither commits.
    std::fs::write(
        worktree.join("GLOSSARY.md"),
        "# Glossary\n\n**Profile**: who signs in.\n",
    )
    .unwrap();
    through_spec(&app, &effort).await;
    std::fs::create_dir_all(worktree.join("docs/adr")).unwrap();
    std::fs::write(worktree.join("docs/adr/0001-profiles.md"), "# Profiles\n").unwrap();

    advance(&app, &effort, stage::TICKETS).await;

    assert_eq!(
        committed_contents(&effort, "GLOSSARY.md").as_deref(),
        Some("# Glossary\n\n**Profile**: who signs in.")
    );
    assert_eq!(
        committed_contents(&effort, "docs/adr/0001-profiles.md").as_deref(),
        Some("# Profiles")
    );
    assert_eq!(git(worktree, &["status", "--porcelain"]), "");
    assert_eq!(
        git(worktree, &["log", "-1", "--format=%cn", "--", "GLOSSARY.md"]),
        "Loom"
    );

    approve_tickets(&app, &effort, json!([ticket("Rename Account to Profile", &[])])).await;
    advance(&app, &effort, stage::IMPLEMENT).await;

    let first = ticket_in_state(effort.id, 1, ticket_state::STUCK).await;
    let first_worktree = first.worktree_path.clone().unwrap();
    assert_ne!(
        first_worktree, effort.worktree_path,
        "the Ticket has a Worktree of its own"
    );
    assert_eq!(
        std::fs::read_to_string(Path::new(&first_worktree).join("GLOSSARY.md")).unwrap(),
        "# Glossary\n\n**Profile**: who signs in.\n"
    );
    assert!(Path::new(&first_worktree).join("docs/adr/0001-profiles.md").exists());

    commit_file(
        &first_worktree,
        "GLOSSARY.md",
        "# Glossary\n\n**Profile**: who signs in.\n\n**Avatar**: a Profile's picture.\n",
    );
    finish_work(&app, &first).await;
    ticket_in_state(effort.id, 1, ticket_state::DONE).await;

    assert_eq!(Effort::find_or_fail(effort.id).await.unwrap().error, None);
    assert_eq!(
        std::fs::read_to_string(worktree.join("GLOSSARY.md")).unwrap(),
        "# Glossary\n\n**Profile**: who signs in.\n\n**Avatar**: a Profile's picture.\n"
    );
}

#[laravel::test]
async fn a_file_other_than_a_document_left_uncommitted_refuses_the_move_to_tickets(app: Application) {
    let effort = start_effort(&app, "stray-file", &[]).await;
    let worktree = Path::new(&effort.worktree_path);
    through_spec(&app, &effort).await;

    std::fs::write(worktree.join("GLOSSARY.md"), "# Glossary\n").unwrap();
    std::fs::write(worktree.join("scratch.txt"), "notes\n").unwrap();
    let head = git(worktree, &["rev-parse", "HEAD"]);

    let refused = refused_move(&app, &effort, stage::TICKETS).await;
    assert!(refused.contains("scratch.txt"), "{refused}");
    assert!(!refused.contains("GLOSSARY.md"), "{refused}");
    assert_eq!(Effort::find_or_fail(effort.id).await.unwrap().stage, stage::SPEC);
    assert_eq!(git(worktree, &["rev-parse", "HEAD"]), head, "nothing was committed");
    assert_eq!(
        Session::query()
            .filter(Session::effort_id.eq(effort.id) & Session::kind.eq(kind::TICKETS))
            .count()
            .await
            .unwrap(),
        0
    );

    std::fs::remove_file(worktree.join("scratch.txt")).unwrap();
    advance(&app, &effort, stage::TICKETS).await;
    assert_eq!(
        committed_contents(&effort, "GLOSSARY.md").as_deref(),
        Some("# Glossary")
    );
}

#[laravel::test]
async fn documents_written_while_slicing_tickets_are_committed_when_implementing_starts(app: Application) {
    let effort = start_effort(
        &app,
        "tickets-documents",
        &[("config.yaml", "base_branch: main\nparallel_tickets: 2\n")],
    )
    .await;
    let worktree = Path::new(&effort.worktree_path);
    through_spec(&app, &effort).await;

    // Nothing left over: the move commits nothing.
    let head = git(worktree, &["rev-parse", "HEAD"]);
    advance(&app, &effort, stage::TICKETS).await;
    assert_eq!(git(worktree, &["rev-parse", "HEAD"]), head);

    std::fs::create_dir_all(worktree.join("src/billing")).unwrap();
    std::fs::write(worktree.join("src/billing/GLOSSARY-MAP.md"), "# Billing\n").unwrap();
    approve_tickets(&app, &effort, json!([ticket("Greeting text", &[])])).await;
    advance(&app, &effort, stage::IMPLEMENT).await;

    assert_eq!(
        committed_contents(&effort, "src/billing/GLOSSARY-MAP.md").as_deref(),
        Some("# Billing")
    );
    let first = ticket_in_state(effort.id, 1, ticket_state::STUCK).await;
    assert!(
        Path::new(&first.worktree_path.unwrap())
            .join("src/billing/GLOSSARY-MAP.md")
            .exists()
    );
}

#[laravel::test]
async fn a_ticket_in_the_efforts_worktree_isnt_held_to_the_documents_the_grill_left_uncommitted(app: Application) {
    let effort = start_effort(
        &app,
        "grill-documents-one-at-a-time",
        &[("config.yaml", "base_branch: main\nparallel_tickets: 1\n")],
    )
    .await;
    std::fs::write(Path::new(&effort.worktree_path).join("GLOSSARY.md"), "# Glossary\n").unwrap();

    through_tickets(&app, &effort, json!([ticket("Greeting text", &[])])).await;
    advance(&app, &effort, stage::IMPLEMENT).await;
    let first = ticket_in_state(effort.id, 1, ticket_state::STUCK).await;
    assert_eq!(first.worktree_path.as_deref(), Some(effort.worktree_path.as_str()));

    // The Ticket's agent commits only its own work.
    let worktree = Path::new(&effort.worktree_path);
    std::fs::write(worktree.join("greeting.txt"), "Hello\n").unwrap();
    git(worktree, &["add", "greeting.txt"]);
    git(worktree, &["commit", "-q", "-m", "add greeting.txt"]);
    finish_work(&app, &first).await;

    ticket_in_state(effort.id, 1, ticket_state::DONE).await;
    assert!(
        !last_message_to(first.session_id.unwrap())
            .await
            .contains("uncommitted changes")
    );
    assert_eq!(
        committed_contents(&effort, "GLOSSARY.md").as_deref(),
        Some("# Glossary")
    );
}

#[laravel::test]
async fn implementing_in_grill_builds_in_place_whatever_is_left_uncommitted(app: Application) {
    let effort = start_effort_with(&app, "quick-in-place", &[], json!({ "route": "quick" })).await;
    let worktree = Path::new(&effort.worktree_path);
    std::fs::write(worktree.join("scratch.txt"), "notes\n").unwrap();
    std::fs::write(worktree.join("GLOSSARY.md"), "# Glossary\n").unwrap();

    implementing_in_grill(&app, &effort).await;

    assert_eq!(
        committed_contents(&effort, "GLOSSARY.md"),
        None,
        "the Grill Session commits its own work"
    );
    assert!(worktree.join("scratch.txt").exists());
}

/// Moves an Effort with one committed file straight to its Merge Stage, its write-up handed over.
async fn ready_to_merge(app: &Application, name: &str, loom_files: &[(&str, &str)]) -> (Effort, Project) {
    let effort = start_effort(app, name, loom_files).await;
    let project = Project::find_or_fail(effort.project_id).await.unwrap();

    commit_file(&effort.worktree_path, "greeting.txt", "Hello\n");
    commit_file(&effort.worktree_path, "farewell.txt", "Bye\n");
    update!(Effort::query().filter(Effort::id.eq(effort.id)) {
        stage: stage::MERGE,
        pr_title: "Greet the user",
        pr_body: "Says hello.\n\n## Why\n\nIt is polite.",
    })
    .await
    .unwrap();

    (Effort::find_or_fail(effort.id).await.unwrap(), project)
}

#[laravel::test]
async fn a_squash_merge_lands_one_commit_in_the_checkout_with_the_write_up_as_its_message(app: Application) {
    let (effort, project) = ready_to_merge(&app, "squash", &[("config.yaml", "merge_method: squash\n")]).await;
    let checkout = Path::new(&project.path);
    let before = git(checkout, &["rev-parse", "HEAD"]);

    app.post(format!("/efforts/{}/merge", effort.id))
        .await
        .assert_redirect();
    let merged = settled(effort.id).await;

    assert_eq!(merged.error, None);
    assert_eq!(merged.stage, stage::DONE);
    assert_eq!(git(checkout, &["rev-parse", "HEAD~1"]), before, "one commit on top");
    assert_eq!(
        git(checkout, &["log", "-1", "--format=%B"]),
        "Greet the user\n\nSays hello.\n\n## Why\n\nIt is polite."
    );
    assert_eq!(
        std::fs::read_to_string(checkout.join("greeting.txt")).unwrap(),
        "Hello\n"
    );
    assert_eq!(git(checkout, &["status", "--porcelain", "--untracked-files=no"]), "");
    assert!(!Path::new(&effort.worktree_path).exists());
    assert_eq!(git(checkout, &["branch", "--list", "loom/*"]), "");
}

#[laravel::test]
async fn a_rebase_merge_puts_the_efforts_commits_on_the_base_branch(app: Application) {
    let (effort, project) = ready_to_merge(&app, "rebase", &[("config.yaml", "merge_method: rebase\n")]).await;
    let checkout = Path::new(&project.path);
    // The Base branch moved on since the Effort was cut.
    std::fs::write(checkout.join("notes.txt"), "Notes\n").unwrap();
    git(checkout, &["add", "notes.txt"]);
    git(checkout, &["commit", "-q", "-m", "notes"]);

    app.post(format!("/efforts/{}/merge", effort.id))
        .await
        .assert_redirect();
    let merged = settled(effort.id).await;

    assert_eq!(merged.error, None);
    assert_eq!(git(checkout, &["rev-list", "--count", "--merges", "main"]), "0");
    assert_eq!(
        git(checkout, &["log", "-3", "--format=%s"]),
        "add farewell.txt\nadd greeting.txt\nnotes"
    );
    assert!(!Path::new(&effort.worktree_path).exists());
}

#[laravel::test]
async fn a_project_that_merges_locally_cuts_and_compares_its_efforts_against_its_own_base_branch(app: Application) {
    let checkout = repository("beside-origin");
    let origin = checkout.with_extension("origin.git");
    git(
        &checkout,
        &["init", "-q", "--bare", "-b", "main", &origin.display().to_string()],
    );
    git(&checkout, &["remote", "add", "origin", &origin.display().to_string()]);
    git(&checkout, &["push", "-q", "origin", "main"]);
    // An earlier Effort that merged locally, which Loom never pushed.
    std::fs::write(checkout.join("landed.txt"), "Landed\n").unwrap();
    git(&checkout, &["add", "landed.txt"]);
    git(&checkout, &["commit", "-q", "-m", "an earlier Effort"]);

    app.post("/projects")
        .json(json!({ "path": checkout.display().to_string() }))
        .await
        .assert_redirect();
    let project = Project::query().first().await.unwrap().unwrap();
    app.post(format!("/projects/{}/efforts", project.id))
        .json(json!({ "title": "Build on it", "idea": "Use what landed." }))
        .await
        .assert_redirect();
    let effort = Effort::query().first().await.unwrap().unwrap();

    assert_eq!(
        git(Path::new(&effort.worktree_path), &["rev-parse", "HEAD"]),
        git(&checkout, &["rev-parse", "main"])
    );
    commit_file(&effort.worktree_path, "greeting.txt", "Hello\n");
    let (patch, _) = patch_and_files(app.get(format!("/efforts/{}/change", effort.id)).await.json());
    assert!(patch.contains("+++ b/greeting.txt"), "{patch}");
    assert!(!patch.contains("landed.txt"), "{patch}");
}

#[laravel::test]
async fn a_local_merge_is_refused_while_an_untracked_file_in_the_checkout_is_in_its_way(app: Application) {
    let (effort, project) = ready_to_merge(&app, "untracked", &[]).await;
    let checkout = Path::new(&project.path);
    let before = git(checkout, &["rev-parse", "main"]);

    std::fs::write(checkout.join("unrelated.txt"), "Mine\n").unwrap();
    app.get(format!("/efforts/{}", effort.id))
        .await
        .assert_inertia()
        .equals("effort.merge_blocked", Value::Null);

    std::fs::write(checkout.join("farewell.txt"), "Mine\n").unwrap();
    app.get(format!("/efforts/{}", effort.id))
        .await
        .assert_inertia()
        .satisfies::<String>("effort.merge_blocked", |blocked| {
            blocked.contains("untracked") && blocked.contains("farewell.txt")
        });
    app.post(format!("/efforts/{}/merge", effort.id))
        .await
        .assert_redirect();

    assert_eq!(settled(effort.id).await.stage, stage::MERGE);
    assert_eq!(git(checkout, &["rev-parse", "main"]), before);
    assert_eq!(
        std::fs::read_to_string(checkout.join("farewell.txt")).unwrap(),
        "Mine\n"
    );
}

#[laravel::test]
async fn a_local_merge_is_refused_with_its_reason_on_a_dirty_checkout_or_one_off_the_base_branch(app: Application) {
    let (effort, project) = ready_to_merge(
        &app,
        "refused",
        &[(
            "config.yaml",
            "base_branch: main
",
        )],
    )
    .await;
    let checkout = Path::new(&project.path);
    let before = git(checkout, &["rev-parse", "main"]);

    std::fs::write(checkout.join("README.md"), "# Mine\n").unwrap();
    app.get(format!("/efforts/{}", effort.id))
        .await
        .assert_inertia()
        .satisfies::<String>("effort.merge_blocked", |blocked| {
            blocked.contains("uncommitted changes")
        });
    app.post(format!("/efforts/{}/merge", effort.id))
        .await
        .assert_redirect();
    let refused = settled(effort.id).await;
    assert_eq!(refused.stage, stage::MERGE);
    assert_eq!(std::fs::read_to_string(checkout.join("README.md")).unwrap(), "# Mine\n");

    git(checkout, &["checkout", "-q", "--", "README.md"]);
    git(checkout, &["checkout", "-q", "-b", "elsewhere"]);
    app.get(format!("/efforts/{}", effort.id))
        .await
        .assert_inertia()
        .satisfies::<String>("effort.merge_blocked", |blocked| {
            blocked.contains("`elsewhere`") && blocked.contains("`main`")
        });
    app.post(format!("/efforts/{}/merge", effort.id))
        .await
        .assert_redirect();
    assert_eq!(settled(effort.id).await.stage, stage::MERGE);
    assert_eq!(git(checkout, &["rev-parse", "main"]), before);
    assert!(Path::new(&effort.worktree_path).exists());

    git(checkout, &["checkout", "-q", "main"]);
    app.get(format!("/efforts/{}", effort.id))
        .await
        .assert_inertia()
        .equals("effort.merge_blocked", Value::Null);
}

#[laravel::test]
async fn a_local_merge_is_refused_until_the_merge_gates_pass_on_the_branch(app: Application) {
    let (effort, project) = ready_to_merge(
        &app,
        "gated",
        &[("gates/final.yaml", "when: merge\nrun: git --version\n")],
    )
    .await;
    let checkout = Path::new(&project.path);
    let before = git(checkout, &["rev-parse", "main"]);

    app.get(format!("/efforts/{}", effort.id))
        .await
        .assert_inertia()
        .satisfies::<String>("effort.merge_blocked", |blocked| blocked.contains("hasn't run yet"));
    app.post(format!("/efforts/{}/merge", effort.id))
        .await
        .assert_redirect();

    assert_eq!(settled(effort.id).await.stage, stage::MERGE);
    assert_eq!(git(checkout, &["rev-parse", "main"]), before);
}

#[laravel::test]
async fn a_ticket_whose_gate_fails_goes_back_to_its_agent_with_the_output(app: Application) {
    let effort = start_effort(
        &app,
        "gate",
        &[(
            "gates/broken.yaml",
            "when: ticket\nrun: node -e \"const e=process.env;console.log([e.FORCE_COLOR,e.CLICOLOR_FORCE,e.CARGO_TERM_COLOR,e.TERM].join(' '));console.log(String.fromCharCode(27)+'[31mnope'+String.fromCharCode(27)+'[0m');process.exit(3)\"\n",
        )],
    )
    .await;

    through_tickets(&app, &effort, json!([ticket("Only", &[])])).await;
    advance(&app, &effort, stage::IMPLEMENT).await;

    let only = ticket_in_state(effort.id, 1, ticket_state::STUCK).await;
    commit_file(&only.worktree_path.clone().unwrap(), "work.txt", "work\n");
    finish_work(&app, &only).await;

    eventually("the Gate's failure to be sent back", async || {
        let message = last_message_to(only.session_id.unwrap()).await;

        (message.contains("The Gate `broken` did not pass")
            && message.contains("nope")
            && message.contains("Exit code: 3"))
        .then_some(())
    })
    .await;

    let term = std::env::var("TERM").unwrap_or_else(|_| "xterm-256color".to_owned());
    let run = GateRun::first_where(GateRun::name.eq("broken")).await.unwrap().unwrap();
    assert!(
        run.output.contains(&format!("1 1 always {term}")),
        "the Gate's command must see colour forced on, but printed {:?}",
        run.output
    );
    assert!(
        run.output.contains("\u{1b}[31mnope"),
        "the Gate's output is stored raw, colour included"
    );
    assert!(
        !last_message_to(only.session_id.unwrap()).await.contains('\u{1b}'),
        "the agent must get the Gate's output without escape codes"
    );

    assert!(
        !Path::new(&effort.worktree_path).join("work.txt").exists(),
        "failed work must not join the Effort's branch"
    );

    app.get(format!("/efforts/{}", effort.id))
        .await
        .assert_inertia()
        .satisfies::<String>("effort.next.blocked", |blocked| blocked.contains("not done yet"));
}

#[laravel::test]
async fn a_broken_loom_folder_is_reported_and_the_defaults_apply(app: Application) {
    let effort = start_effort(&app, "broken", &[("gates/typo.yaml", "when: sometimes\nrun: true\n")]).await;

    app.get(format!("/projects/{}", effort.project_id))
        .await
        .assert_inertia()
        .component("Projects/Show")
        .equals("config.present", true)
        .satisfies::<String>("config.error", |error| error.contains(".loom/gates/typo.yaml"))
        .equals("config.base_branch", "main")
        .has_count("config.gates", 0);
}

#[laravel::test]
async fn a_project_tracks_and_merges_on_github_only_when_its_origin_is_there(app: Application) {
    let elsewhere = start_effort(&app, "elsewhere", &[]).await;

    app.get(format!("/projects/{}", elsewhere.project_id))
        .await
        .assert_inertia()
        .equals("config.error", Value::Null)
        .equals("config.tracker", "local")
        .equals("config.merge_via", "local")
        .equals("config.docs_folder", "docs/efforts");

    let on_github = repository("on-github");
    git(
        &on_github,
        &["remote", "add", "origin", "git@github.com:acme/widgets.git"],
    );
    app.post("/projects")
        .json(json!({ "path": on_github.display().to_string() }))
        .await
        .assert_redirect();
    let project = Project::query()
        .order_by(Project::id.desc())
        .first()
        .await
        .unwrap()
        .unwrap();

    app.get(format!("/projects/{}", project.id))
        .await
        .assert_inertia()
        .equals("config.error", Value::Null)
        .equals("config.tracker", "github")
        .equals("config.merge_via", "pull_request")
        .equals("config.github_url", "https://github.com/acme/widgets");
}

#[laravel::test]
async fn github_settings_without_a_github_origin_are_reported_and_the_defaults_apply(app: Application) {
    let effort = start_effort(
        &app,
        "impossible",
        &[(
            "config.yaml",
            "tracker: github
merge_via: pull_request
merge_method: squash
docs_folder: notes
",
        )],
    )
    .await;

    app.get(format!("/projects/{}", effort.project_id))
        .await
        .assert_inertia()
        .component("Projects/Show")
        .satisfies::<String>("config.error", |error| {
            error.contains("tracker is github") && error.contains("merge_via is pull_request")
        })
        .equals("config.tracker", "local")
        .equals("config.merge_via", "local")
        .equals("config.merge_method", "squash")
        .equals("config.docs_folder", "notes");

    app.get(format!("/efforts/{}", effort.id))
        .await
        .assert_inertia()
        .equals("project.tracker", "local")
        .equals("project.merge_via", "local");
}

#[laravel::test]
async fn ending_an_effort_ends_its_sessions_and_removes_its_worktrees_and_branches(app: Application) {
    let effort = start_effort(&app, "end", &[]).await;

    through_tickets(&app, &effort, json!([ticket("Greeting text", &[])])).await;
    advance(&app, &effort, stage::IMPLEMENT).await;
    let ticket = ticket_in_state(effort.id, 1, ticket_state::STUCK).await;
    let ticket_worktree = ticket.worktree_path.clone().unwrap();
    assert!(Path::new(&ticket_worktree).exists());

    app.delete(format!("/efforts/{}", effort.id)).await.assert_redirect();
    let ended = settled(effort.id).await;

    assert!(ended.ended_at.is_some());
    assert_eq!(ended.error, None);
    assert!(!Path::new(&effort.worktree_path).exists());
    assert!(!Path::new(&ticket_worktree).exists());

    let project = Project::find_or_fail(effort.project_id).await.unwrap();
    assert_eq!(
        git(Path::new(&project.path), &["branch", "--list", "loom/*"]),
        "",
        "the Effort's branches are left behind"
    );
    assert_eq!(
        git(Path::new(&project.path), &["log", "--all", "--format=%s", "--", "docs"]),
        "",
        "the Effort's Spec and Ticket files reached no branch"
    );
    assert!(!Path::new(&project.path).join("docs").exists());

    let open = Session::query()
        .filter(Session::effort_id.eq(effort.id) & Session::state.ne(state::ENDED))
        .count()
        .await
        .unwrap();
    assert_eq!(open, 0);

    app.get(format!("/efforts/{}", effort.id))
        .await
        .assert_inertia()
        .component("Efforts/Show")
        .equals("effort.next", Value::Null);

    app.post(format!("/efforts/{}/advance", effort.id))
        .await
        .assert_redirect();
    assert_eq!(Effort::find_or_fail(effort.id).await.unwrap().stage, stage::IMPLEMENT);

    app.delete(format!("/efforts/{}", effort.id)).await.assert_redirect();
    assert_eq!(Effort::find_or_fail(effort.id).await.unwrap().ended_at, ended.ended_at);
}

#[laravel::test]
async fn a_stage_runs_at_its_projects_model_unless_the_user_picks_another_when_moving_into_it(app: Application) {
    let effort = start_effort(
        &app,
        "models",
        &[(
            "config.yaml",
            "stages:\n  tickets:\n    model: sonnet\n    reasoning_level: medium\n  implement:\n    model: sonnet\n",
        )],
    )
    .await;

    let grill = session_of(effort.id, kind::GRILL).await;
    assert_eq!(
        (grill.model.as_deref(), grill.reasoning_level.as_deref()),
        (None, Some("high")),
        "a Stage nobody chose a level for starts at high"
    );

    through_tickets(&app, &effort, json!([ticket("Greeting text", &[])])).await;

    let slicer = session_of(effort.id, kind::TICKETS).await;
    assert_eq!(
        (slicer.model.as_deref(), slicer.reasoning_level.as_deref()),
        (Some("sonnet"), Some("medium"))
    );

    app.post(format!("/efforts/{}/advance", effort.id))
        .json(json!({ "model": "opus", "reasoning_level": "max" }))
        .await
        .assert_redirect();

    let first = ticket_in_state(effort.id, 1, ticket_state::STUCK).await;
    let implementer = Session::find_or_fail(first.session_id.unwrap()).await.unwrap();
    assert_eq!(
        (implementer.model.as_deref(), implementer.reasoning_level.as_deref()),
        (Some("opus"), Some("max"))
    );
}

#[laravel::test]
async fn no_ticket_starts_while_the_usage_limit_is_reached_and_they_start_once_it_resets(app: Application) {
    let effort = start_effort(&app, "limited", &[]).await;
    through_tickets(&app, &effort, json!([ticket("Greeting text", &[])])).await;

    app.post("/chats")
        .json(json!({ "prompt": "hit the limit" }))
        .await
        .assert_redirect();
    let chat = Session::query()
        .order_by(Session::id.desc())
        .first()
        .await
        .unwrap()
        .unwrap();
    session_in_state(chat.id, state::INTERRUPTED).await;

    advance(&app, &effort, stage::IMPLEMENT).await;
    app.tick("start-held-tickets").await.unwrap();

    assert_eq!(
        ticket_in_state(effort.id, 1, ticket_state::PENDING).await.session_id,
        None
    );

    app.travel(2.hours());
    app.tick("start-held-tickets").await.unwrap();

    assert!(
        ticket_in_state(effort.id, 1, ticket_state::STUCK)
            .await
            .session_id
            .is_some()
    );
}

#[laravel::test]
async fn no_ticket_starts_while_an_update_waits_to_install(app: Application) {
    let effort = start_effort(&app, "updating", &[]).await;
    through_tickets(&app, &effort, json!([ticket("Greeting text", &[])])).await;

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
    session_in_state(chat.id, state::WORKING).await;

    app.resolve::<Updates>()
        .await
        .offer(
            Update {
                version: "9.9.9".to_owned(),
                notes: String::new(),
            },
            || {},
        )
        .await;
    app.post("/update/installation")
        .json(json!({ "now": false }))
        .await
        .assert_redirect();

    advance(&app, &effort, stage::IMPLEMENT).await;
    app.tick("start-held-tickets").await.unwrap();

    assert_eq!(
        ticket_in_state(effort.id, 1, ticket_state::PENDING).await.session_id,
        None
    );

    app.delete("/update/installation").await.assert_redirect();
    app.tick("start-held-tickets").await.unwrap();

    assert!(
        ticket_in_state(effort.id, 1, ticket_state::RUNNING)
            .await
            .session_id
            .is_some()
    );
}

#[laravel::test]
async fn each_ticket_carries_the_size_claude_code_gave_it(app: Application) {
    let effort = start_effort(&app, "sizes", &[]).await;

    through_tickets(
        &app,
        &effort,
        json!([ticket("Greeting text", &[]), { "title": "Docs", "what_to_build": "Write docs.",
            "acceptance_criteria": ["Read well."], "blocked_by": [1], "size": "S" }]),
    )
    .await;

    app.get(format!("/efforts/{}", effort.id))
        .await
        .assert_inertia()
        .equals("tickets.0.size", "M")
        .equals("tickets.1.size", "S")
        .equals("tickets.1.estimate", Value::Null);
}

#[laravel::test]
async fn a_ticket_without_a_size_is_sent_back(app: Application) {
    let effort = start_effort(&app, "unsized", &[]).await;
    let grill = session_of(effort.id, kind::GRILL).await;
    session_in_state(grill.id, state::IDLE).await;
    advance(&app, &effort, stage::SPEC).await;
    session_in_state(grill.id, state::IDLE).await;
    call_tool(
        &app,
        &grill,
        "submit_spec",
        json!({ "title": "Greeting", "body": "No greeting." }),
    )
    .await;
    let draft = pending_draft(effort.id, "spec").await;
    app.put(format!("/drafts/{}", draft.id))
        .json(json!({ "decision": "approve" }))
        .await
        .assert_redirect();
    settled(effort.id).await;
    advance(&app, &effort, stage::TICKETS).await;
    let slicer = session_of(effort.id, kind::TICKETS).await;
    session_in_state(slicer.id, state::IDLE).await;

    let refused = call_tool(
        &app,
        &slicer,
        "submit_tickets",
        json!({ "tickets": [{ "title": "Docs", "what_to_build": "Write docs.", "acceptance_criteria": [], "blocked_by": [] }] }),
    )
    .await;

    assert_eq!(refused["isError"], true);
    assert!(refused.to_string().contains("size"), "{refused}");
}

const VERSIONED: (&str, &str) = ("config.yaml", "versioning:\n  scheme: semver\n");

async fn in_spec_stage(app: &Application, effort: &Effort) -> Session {
    let grill = session_of(effort.id, kind::GRILL).await;
    session_in_state(grill.id, state::IDLE).await;
    advance(app, effort, stage::SPEC).await;
    session_in_state(grill.id, state::IDLE).await;

    grill
}

#[laravel::test]
async fn an_effort_carries_the_bump_its_spec_proposed_and_the_user_may_change_it(app: Application) {
    let effort = start_effort(
        &app,
        "bump",
        &[
            VERSIONED,
            (
                "gates/bump.yaml",
                "when: merge\nrun: 'node -e \"process.exit(process.env.LOOM_BUMP === ''major'' ? 0 : 1)\"'\n",
            ),
        ],
    )
    .await;
    let grill = in_spec_stage(&app, &effort).await;

    let unbumped = call_tool(
        &app,
        &grill,
        "submit_spec",
        json!({ "title": "Greeting", "body": "No greeting." }),
    )
    .await;
    assert_eq!(
        unbumped["isError"], true,
        "a versioned Project needs a Bump with the Spec"
    );
    assert!(unbumped.to_string().contains("bump"), "{unbumped}");

    call_tool(
        &app,
        &grill,
        "submit_spec",
        json!({ "title": "Greeting", "body": "No greeting.", "bump": "minor", "bump_reason": "A new feature." }),
    )
    .await;
    let draft = pending_draft(effort.id, "spec").await;
    app.put(format!("/drafts/{}", draft.id))
        .json(json!({ "decision": "approve" }))
        .await
        .assert_redirect();
    settled(effort.id).await;

    app.get(format!("/efforts/{}", effort.id))
        .await
        .assert_inertia()
        .equals("effort.bump", "minor")
        .equals("effort.bump_reason", "A new feature.");

    app.put(format!("/efforts/{}/bump", effort.id))
        .json(json!({ "bump": "huge" }))
        .await
        .assert_invalid(&["bump"]);
    app.put(format!("/efforts/{}/bump", effort.id))
        .json(json!({ "bump": "major" }))
        .await
        .assert_redirect();
    assert_eq!(
        Effort::find_or_fail(effort.id).await.unwrap().bump.as_deref(),
        Some("major")
    );

    // A Gate can check the Bump: this one passes only for a major change.
    app.post(format!("/efforts/{}/gate-runs", effort.id))
        .await
        .assert_redirect();
    settled(effort.id).await;

    let run = GateRun::first_where(GateRun::name.eq("bump")).await.unwrap().unwrap();
    assert_eq!(run.status, "passed", "{}", run.output);
}

#[laravel::test]
async fn a_project_that_does_not_version_takes_a_spec_without_a_bump(app: Application) {
    let effort = start_effort(&app, "unversioned", &[]).await;
    let grill = in_spec_stage(&app, &effort).await;

    let taken = call_tool(
        &app,
        &grill,
        "submit_spec",
        json!({ "title": "Greeting", "body": "No greeting." }),
    )
    .await;

    assert_eq!(taken["isError"], false);
}

/// A Ticket's or an Effort's Change as its sub-resource serves it: the whole patch, joined from
/// each file's part, and the files without their parts.
fn patch_and_files(mut change: Value) -> (String, Value) {
    let mut patch = String::new();

    for file in change["files"].as_array_mut().unwrap() {
        patch.push_str(file["patch"].as_str().unwrap());
        file.as_object_mut().unwrap().remove("patch");
    }

    (patch, change["files"].take())
}

#[laravel::test]
async fn an_efforts_change_holds_its_commits_and_the_uncommitted_and_untracked_work_in_its_worktree(app: Application) {
    let effort = start_effort(&app, "change", &[]).await;
    let worktree = Path::new(&effort.worktree_path);

    app.get(format!("/efforts/{}", effort.id))
        .await
        .assert_inertia()
        .equals("effort.change", Value::Null);

    std::fs::write(worktree.join(".gitignore"), "*.log\n").unwrap();
    commit_file(&effort.worktree_path, "greeting.txt", "Hello\n");
    std::fs::write(worktree.join("README.md"), "# Test\n\nSays hello.\n").unwrap();
    std::fs::write(worktree.join("notes.txt"), "Not yet added.\n").unwrap();
    std::fs::write(worktree.join("debug.log"), "Ignored.\n").unwrap();
    let index = std::fs::read(Path::new(&git(worktree, &["rev-parse", "--git-path", "index"]))).ok();
    let status = git(worktree, &["status", "--porcelain"]);

    let response = app.get(format!("/efforts/{}/change", effort.id)).await;
    response.assert_ok();
    let (patch, files) = patch_and_files(response.json());

    assert!(patch.contains("+++ b/greeting.txt"), "{patch}");
    assert!(patch.contains("+Says hello."), "{patch}");
    assert!(patch.contains("+++ b/notes.txt"), "{patch}");
    assert!(!patch.contains("debug.log"), "{patch}");
    assert_eq!(
        files
            .as_array()
            .unwrap()
            .iter()
            .find(|file| file["path"] == "README.md")
            .cloned(),
        Some(
            json!({ "path": "README.md", "old_path": null, "status": "modified", "added": 2, "removed": 0, "too_large": false })
        )
    );

    assert_eq!(git(worktree, &["status", "--porcelain"]), status);
    assert_eq!(
        std::fs::read(Path::new(&git(worktree, &["rev-parse", "--git-path", "index"]))).ok(),
        index,
        "computing the Change touched the Worktree's index"
    );

    // .gitignore, greeting.txt, README.md and notes.txt.
    app.get(format!("/efforts/{}", effort.id))
        .await
        .assert_inertia()
        .equals("effort.change", json!({ "files": 4, "added": 5, "removed": 0 }));
}

#[laravel::test]
async fn an_efforts_change_reports_renames_as_renames_and_binary_files_as_binary(app: Application) {
    let effort = start_effort(&app, "change-kinds", &[]).await;
    let worktree = Path::new(&effort.worktree_path);

    git(worktree, &["mv", "README.md", "GUIDE.md"]);
    std::fs::write(worktree.join("logo.png"), [0u8, 159, 146, 150, 0, 1, 2]).unwrap();
    git(worktree, &["add", "-A"]);
    git(worktree, &["commit", "-q", "-m", "rename and add a logo"]);

    let (_, files) = patch_and_files(app.get(format!("/efforts/{}/change", effort.id)).await.json());

    assert_eq!(
        files,
        json!([
            { "path": "GUIDE.md", "old_path": "README.md", "status": "renamed", "added": 0, "removed": 0, "too_large": false },
            { "path": "logo.png", "old_path": null, "status": "binary", "added": 0, "removed": 0, "too_large": false },
        ])
    );
}

#[laravel::test]
async fn the_effort_page_hears_when_a_turn_of_one_of_its_sessions_ends(app: Application) {
    let effort = start_effort(&app, "turn-ended", &[]).await;
    let grill = session_of(effort.id, kind::GRILL).await;
    session_in_state(grill.id, state::IDLE).await;
    let mut changes = app.resolve::<SessionHub>().await.subscribe_to_changes();

    app.post(format!("/sessions/{}/messages", grill.id))
        .json(json!({ "text": "and then?" }))
        .await
        .assert_redirect();

    eventually("the Effort to be announced as changed", async || {
        while let Ok(change) = changes.try_recv() {
            if change.topic == "efforts" && change.id == effort.id {
                return Some(());
            }
        }

        None
    })
    .await;
}

#[laravel::test]
async fn a_tickets_change_leaves_out_other_tickets_work_brought_in_when_loom_brought_it_up_to_date(app: Application) {
    let effort = start_effort(
        &app,
        "ticket-change",
        &[
            ("config.yaml", "base_branch: main\nparallel_tickets: 2\n"),
            (
                "gates/second-fails.yaml",
                "when: ticket\nrun: node -e \"process.exit(require('fs').existsSync('second.txt')?1:0)\"\n",
            ),
        ],
    )
    .await;

    through_tickets(&app, &effort, json!([ticket("First", &[]), ticket("Second", &[])])).await;
    advance(&app, &effort, stage::IMPLEMENT).await;

    let first = ticket_in_state(effort.id, 1, ticket_state::STUCK).await;
    let second = ticket_in_state(effort.id, 2, ticket_state::STUCK).await;
    let second_worktree = second.worktree_path.clone().unwrap();

    commit_file(&first.worktree_path.clone().unwrap(), "first.txt", "one\n");
    finish_work(&app, &first).await;
    ticket_in_state(effort.id, 1, ticket_state::DONE).await;

    // Loom merges the Effort's branch, now holding the first Ticket, into the second before its
    // Gate fails and sends it back.
    commit_file(&second_worktree, "second.txt", "two\nlines\n");
    finish_work(&app, &second).await;
    eventually("the second Ticket to be sent back", async || {
        last_message_to(second.session_id.unwrap())
            .await
            .contains("second-fails")
            .then_some(())
    })
    .await;
    assert!(Path::new(&second_worktree).join("first.txt").exists());

    let response = app.get(format!("/tickets/{}/change", second.id)).await;
    response.assert_ok();
    let (patch, files) = patch_and_files(response.json());

    assert!(patch.contains("+++ b/second.txt"), "{patch}");
    assert!(!patch.contains("first.txt"), "{patch}");
    assert_eq!(
        files,
        json!([{ "path": "second.txt", "old_path": null, "status": "added", "added": 2, "removed": 0, "too_large": false }])
    );

    app.get(format!("/efforts/{}", effort.id))
        .await
        .assert_inertia()
        .equals("tickets.1.change", json!({ "files": 1, "added": 2, "removed": 0 }));
}

#[laravel::test]
async fn a_tickets_change_is_still_served_after_it_merges_and_its_worktree_is_gone(app: Application) {
    let effort = start_effort(&app, "frozen-ticket", &[]).await;

    through_tickets(&app, &effort, json!([ticket("Greeting text", &[])])).await;
    advance(&app, &effort, stage::IMPLEMENT).await;
    let ticket = ticket_in_state(effort.id, 1, ticket_state::STUCK).await;
    let worktree = ticket.worktree_path.clone().unwrap();

    commit_file(&worktree, "greeting.txt", "Hello\nthere\n");
    finish_work(&app, &ticket).await;
    ticket_in_state(effort.id, 1, ticket_state::DONE).await;
    eventually("the Ticket's Worktree to be removed", async || {
        (!Path::new(&worktree).exists()).then_some(())
    })
    .await;

    let (patch, files) = patch_and_files(app.get(format!("/tickets/{}/change", ticket.id)).await.json());

    assert!(patch.contains("+++ b/greeting.txt"), "{patch}");
    assert_eq!(
        files,
        json!([{ "path": "greeting.txt", "old_path": null, "status": "added", "added": 2, "removed": 0, "too_large": false }])
    );
    app.get(format!("/efforts/{}", effort.id))
        .await
        .assert_inertia()
        .equals("tickets.0.change", json!({ "files": 1, "added": 2, "removed": 0 }));
}

#[laravel::test]
async fn an_ended_efforts_change_and_its_tickets_changes_are_still_served_uncommitted_work_included(app: Application) {
    let effort = start_effort(&app, "frozen-end", &[]).await;

    through_tickets(&app, &effort, json!([ticket("Greeting text", &[])])).await;
    advance(&app, &effort, stage::IMPLEMENT).await;
    let ticket = ticket_in_state(effort.id, 1, ticket_state::STUCK).await;
    let ticket_worktree = ticket.worktree_path.clone().unwrap();

    commit_file(&effort.worktree_path, "plan.txt", "Plan\n");
    std::fs::write(Path::new(&effort.worktree_path).join("draft.txt"), "Half done\n").unwrap();
    std::fs::write(Path::new(&ticket_worktree).join("idea.txt"), "Uncommitted\nidea\n").unwrap();

    app.delete(format!("/efforts/{}", effort.id)).await.assert_redirect();
    let ended = settled(effort.id).await;
    assert_eq!(ended.error, None);
    assert!(!Path::new(&effort.worktree_path).exists());
    assert!(!Path::new(&ticket_worktree).exists());

    let (effort_patch, _) = patch_and_files(app.get(format!("/efforts/{}/change", effort.id)).await.json());
    assert!(effort_patch.contains("+++ b/plan.txt"), "{effort_patch}");
    assert!(effort_patch.contains("+Half done"), "{effort_patch}");

    let (_, ticket_files) = patch_and_files(app.get(format!("/tickets/{}/change", ticket.id)).await.json());
    assert_eq!(
        ticket_files,
        json!([{ "path": "idea.txt", "old_path": null, "status": "added", "added": 2, "removed": 0, "too_large": false }])
    );

    app.get(format!("/efforts/{}", effort.id))
        .await
        .assert_inertia()
        // plan.txt and draft.txt, beside the Spec and Ticket files the Local Tracker published.
        .equals("effort.change.files", 4)
        .equals("tickets.0.change", json!({ "files": 1, "added": 2, "removed": 0 }));
}

#[laravel::test]
async fn an_efforts_change_stays_live_when_its_pull_request_fails_to_merge(app: Application) {
    let effort = start_effort(&app, "failed-merge", &[]).await;
    let project = Project::find_or_fail(effort.project_id).await.unwrap();
    let origin = Path::new(&project.path).with_extension("origin.git");
    git(
        Path::new(&project.path),
        &["init", "-q", "--bare", "-b", "main", &origin.display().to_string()],
    );
    // A GitHub origin, so the Effort merges through a pull request, whose pushes land beside it.
    let github = "https://github.com/acme/widgets.git";
    git(Path::new(&project.path), &["remote", "add", "origin", github]);
    git(
        Path::new(&project.path),
        &["config", &format!("url.{}.pushInsteadOf", origin.display()), github],
    );
    git(Path::new(&project.path), &["push", "-q", "origin", "main"]);

    commit_file(
        &effort.worktree_path,
        "greeting.txt",
        "Hello
",
    );
    update!(Effort::query().filter(Effort::id.eq(effort.id)) { stage: stage::MERGE, pr_number: 7_i64 })
        .await
        .unwrap();

    app.post(format!("/efforts/{}/merge", effort.id))
        .await
        .assert_redirect();
    let failed = settled(effort.id).await;

    // There is no such pull request on GitHub, so merging it fails, after the push.
    assert!(failed.error.is_some());
    assert_eq!(failed.frozen_patch, None);
    assert_eq!(
        git(&origin, &["rev-parse", &effort.branch]),
        git(Path::new(&effort.worktree_path), &["rev-parse", "HEAD"])
    );

    // A Fix Session's later work still shows, as the branch it lands on is still there.
    commit_file(
        &effort.worktree_path,
        "later.txt",
        "After the failed merge
",
    );

    let (patch, _) = patch_and_files(app.get(format!("/efforts/{}/change", effort.id)).await.json());
    assert!(patch.contains("+++ b/greeting.txt"), "{patch}");
    assert!(patch.contains("+++ b/later.txt"), "{patch}");
    app.get(format!("/efforts/{}", effort.id))
        .await
        .assert_inertia()
        .equals("effort.change", json!({ "files": 2, "added": 2, "removed": 0 }));
}

#[laravel::test]
async fn a_merged_pull_request_says_why_the_checkout_was_left_behind(app: Application) {
    let effort = start_effort(&app, "fast-forward", &[]).await;
    let project = Project::find_or_fail(effort.project_id).await.unwrap();
    let checkout = Path::new(&project.path);
    let origin = checkout.with_extension("origin.git");
    git(
        checkout,
        &["init", "-q", "--bare", "-b", "main", &origin.display().to_string()],
    );
    // A GitHub origin that takes pushes only, so the merge lands but the checkout can't fetch it.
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
        json!({ "pulls": [{ "number": 7, "head": effort.branch }] }).to_string(),
    )
    .unwrap();
    commit_file(&effort.worktree_path, "greeting.txt", "Hello\n");
    update!(Effort::query().filter(Effort::id.eq(effort.id)) { stage: stage::MERGE, pr_number: 7_i64 })
        .await
        .unwrap();

    app.post(format!("/efforts/{}/merge", effort.id))
        .await
        .assert_redirect();
    let merged = settled(effort.id).await;

    assert_eq!(merged.error, None);
    assert_eq!(merged.stage, stage::DONE);
    assert_eq!(git(&origin, &["show", "main:greeting.txt"]), "Hello");
    let failed = merged.fast_forward_failed.unwrap();
    assert!(failed.starts_with("Loom couldn't fetch from origin"), "{failed}");
    app.get(format!("/efforts/{}", effort.id))
        .await
        .assert_inertia()
        .equals("effort.fast_forward_failed", failed);
}

#[laravel::test]
async fn one_ticket_at_a_time_runs_in_the_efforts_worktree_and_its_gates_run_there(app: Application) {
    let effort = start_effort(
        &app,
        "one-at-a-time",
        &[
            ("config.yaml", "base_branch: main\nparallel_tickets: 1\n"),
            (
                "gates/no-bad.yaml",
                "when: ticket\nrun: node -e \"process.exit(require('fs').existsSync('bad.txt')?1:0)\"\n",
            ),
        ],
    )
    .await;
    let project = Project::find_or_fail(effort.project_id).await.unwrap();

    through_tickets(
        &app,
        &effort,
        json!([ticket("Greeting text", &[]), ticket("Greeting page", &[])]),
    )
    .await;
    advance(&app, &effort, stage::IMPLEMENT).await;

    let first = ticket_in_state(effort.id, 1, ticket_state::STUCK).await;
    assert_eq!(first.worktree_path.as_deref(), Some(effort.worktree_path.as_str()));
    assert_eq!(first.branch, None);
    assert_eq!(
        Session::find_or_fail(first.session_id.unwrap()).await.unwrap().cwd,
        effort.worktree_path
    );
    assert_eq!(
        git(
            Path::new(&project.path),
            &["branch", "--list", "loom/*", "--format=%(refname:short)"]
        ),
        effort.branch,
        "no Ticket branch is cut"
    );
    assert!(!Path::new(&format!("{}-t1", effort.worktree_path)).exists());
    assert_eq!(
        ticket_in_state(effort.id, 2, ticket_state::PENDING).await.session_id,
        None,
        "only one Ticket runs at a time"
    );

    // Loom publishes the Ticket's states on the branch the agent works on, without taking its
    // staged or untracked work along.
    let worktree = Path::new(&effort.worktree_path);
    std::fs::write(worktree.join("staged.txt"), "staged\n").unwrap();
    git(worktree, &["add", "staged.txt"]);
    std::fs::write(worktree.join("scratch.txt"), "scratch\n").unwrap();
    finish_work(&app, &first).await;
    eventually("the uncommitted work to be sent back", async || {
        last_message_to(first.session_id.unwrap())
            .await
            .contains("uncommitted changes")
            .then_some(())
    })
    .await;
    ticket_in_state(effort.id, 1, ticket_state::STUCK).await;
    assert_eq!(
        git(worktree, &["status", "--porcelain"]),
        "A  staged.txt\n?? scratch.txt"
    );
    assert_eq!(
        git(worktree, &["log", "-1", "--format=%an %s", "--name-only"]),
        format!(
            "Loom docs: Ticket 1 of Greeting is stuck\n\ndocs/efforts/{}/tickets/01-greeting-text.md",
            effort.slug
        )
    );
    git(worktree, &["rm", "-q", "--cached", "staged.txt"]);
    std::fs::remove_file(worktree.join("staged.txt")).unwrap();
    std::fs::remove_file(worktree.join("scratch.txt")).unwrap();

    // Its Gate runs in the Effort's Worktree, and a failure sends the Ticket back.
    commit_file(&effort.worktree_path, "bad.txt", "bad\n");
    finish_work(&app, &first).await;
    eventually("the Gate's failure to be sent back", async || {
        last_message_to(first.session_id.unwrap())
            .await
            .contains("The Gate `no-bad` did not pass")
            .then_some(())
    })
    .await;
    ticket_in_state(effort.id, 1, ticket_state::STUCK).await;

    git(Path::new(&effort.worktree_path), &["rm", "-q", "bad.txt"]);
    git(
        Path::new(&effort.worktree_path),
        &["commit", "-q", "-m", "drop bad.txt"],
    );
    commit_file(&effort.worktree_path, "greeting.txt", "Hello\nthere\n");
    finish_work(&app, &first).await;
    ticket_in_state(effort.id, 1, ticket_state::DONE).await;
    assert_eq!(
        session_in_state(first.session_id.unwrap(), state::ENDED).await.state,
        state::ENDED
    );
    assert!(Path::new(&effort.worktree_path).join("greeting.txt").exists());

    // The next Ticket starts where the first left the Effort's branch, and its Change, live while
    // it runs and frozen once done, holds only its own commits.
    let second = ticket_in_state(effort.id, 2, ticket_state::STUCK).await;
    assert_eq!(second.worktree_path.as_deref(), Some(effort.worktree_path.as_str()));
    commit_file(&effort.worktree_path, "page.txt", "page\n");

    let page = json!([{ "path": "page.txt", "old_path": null, "status": "added", "added": 1, "removed": 0, "too_large": false }]);
    let (_, live) = patch_and_files(app.get(format!("/tickets/{}/change", second.id)).await.json());
    assert_eq!(live, page);

    finish_work(&app, &second).await;
    ticket_in_state(effort.id, 2, ticket_state::DONE).await;

    let (_, first_files) = patch_and_files(app.get(format!("/tickets/{}/change", first.id)).await.json());
    assert_eq!(
        first_files,
        json!([{ "path": "greeting.txt", "old_path": null, "status": "added", "added": 2, "removed": 0, "too_large": false }])
    );
    commit_file(&effort.worktree_path, "later.txt", "later\n");
    let (_, frozen) = patch_and_files(app.get(format!("/tickets/{}/change", second.id)).await.json());
    assert_eq!(frozen, page, "a done Ticket's Change is frozen");

    let ticket_runs = GateRun::query()
        .filter(GateRun::trigger.eq("ticket"))
        .get()
        .await
        .unwrap();
    assert_eq!(ticket_runs.iter().filter(|run| run.status == "passed").count(), 2);
}

#[laravel::test]
async fn a_stuck_ticket_working_in_the_efforts_worktree_leaves_its_work_there_until_the_effort_ends(app: Application) {
    let effort = start_effort(
        &app,
        "one-stuck",
        &[("config.yaml", "base_branch: main\nparallel_tickets: 1\n")],
    )
    .await;

    through_tickets(&app, &effort, json!([ticket("Greeting text", &[])])).await;
    advance(&app, &effort, stage::IMPLEMENT).await;
    let ticket = ticket_in_state(effort.id, 1, ticket_state::STUCK).await;

    commit_file(&effort.worktree_path, "greeting.txt", "Hello\n");
    std::fs::write(Path::new(&effort.worktree_path).join("idea.txt"), "Half done\n").unwrap();
    assert!(Path::new(&effort.worktree_path).join("idea.txt").exists());

    app.delete(format!("/efforts/{}", effort.id)).await.assert_redirect();
    let ended = settled(effort.id).await;
    assert_eq!(ended.error, None);
    assert!(!Path::new(&effort.worktree_path).exists());

    let project = Project::find_or_fail(effort.project_id).await.unwrap();
    assert_eq!(git(Path::new(&project.path), &["branch", "--list", "loom/*"]), "");

    let (_, files) = patch_and_files(app.get(format!("/tickets/{}/change", ticket.id)).await.json());
    assert_eq!(
        files,
        json!([
            { "path": "greeting.txt", "old_path": null, "status": "added", "added": 1, "removed": 0, "too_large": false },
            { "path": "idea.txt", "old_path": null, "status": "added", "added": 1, "removed": 0, "too_large": false },
        ])
    );
}

/// A Folder Project, its `vendor` and `docs/api` folders outside its Snapshot, and its files as they
/// were before Loom ran an Effort there.
struct Folder {
    path: std::path::PathBuf,
    files: Vec<(String, String)>,
}

/// Every file in the folder with its contents.
fn files_in(folder: &Path) -> Vec<(String, String)> {
    fn walk(root: &Path, at: &Path, files: &mut Vec<(String, String)>) {
        for entry in std::fs::read_dir(at).unwrap().flatten() {
            let path = entry.path();

            if path.is_dir() {
                walk(root, &path, files);
            } else {
                let relative = path
                    .strip_prefix(root)
                    .unwrap()
                    .display()
                    .to_string()
                    .replace('\\', "/");
                files.push((relative, std::fs::read_to_string(&path).unwrap()));
            }
        }
    }

    let mut files = Vec::new();
    walk(folder, folder, &mut files);
    files.sort();

    files
}

/// Registers a plain folder as a Folder Project, waits for its first Snapshot, edits the folder
/// as the user would meanwhile, and starts an Effort whose idea asks Claude Code what it may not do.
async fn start_folder_effort(app: &Application, name: &str, config: &str) -> (Effort, Folder) {
    let path = plain_folder(name);
    for (file, contents) in [
        ("vendor/lib.c", "int lib;\n"),
        ("docs/api/readme.txt", "Read me.\n"),
        ("build.xml", "<project/>\n"),
        (".loom/config.yaml", config),
        (".loom/gates/compiles.yaml", "when: ticket\nrun: git --version\n"),
        (".loom/gates/final.yaml", "when: merge\nrun: git --version\n"),
    ] {
        std::fs::create_dir_all(path.join(file).parent().unwrap()).unwrap();
        std::fs::write(path.join(file), contents).unwrap();
    }

    app.post("/projects")
        .json(json!({ "path": path.display().to_string() }))
        .await
        .assert_redirect();
    let project = Project::query()
        .order_by(Project::id.desc())
        .first()
        .await
        .unwrap()
        .unwrap();
    eventually("the first Snapshot", async || {
        Project::find_or_fail(project.id)
            .await
            .unwrap()
            .snapshot_state
            .filter(|state| state == "done")
    })
    .await;

    std::fs::write(path.join("src/main.c"), "int main(void);\n").unwrap();
    let files = files_in(&path);

    app.post(format!("/projects/{}/efforts", project.id))
        .json(json!({ "title": "Add a greeting", "idea": "which tools are denied" }))
        .await
        .assert_redirect();
    let effort = Effort::query()
        .order_by(Effort::id.desc())
        .first()
        .await
        .unwrap()
        .expect("an Effort");

    (effort, Folder { path, files })
}

fn is_link(path: &Path) -> bool {
    std::fs::symlink_metadata(path).is_ok_and(|meta| meta.is_symlink())
}

#[laravel::test]
async fn a_folder_projects_effort_starts_from_a_fresh_snapshot_in_a_worktree_outside_the_folder(app: Application) {
    let (effort, folder) = start_folder_effort(&app, "folder-effort", "snapshot:\n  paths: [src, .loom]\n").await;
    let worktree = Path::new(&effort.worktree_path);

    assert!(!worktree.starts_with(&folder.path), "{}", effort.worktree_path);
    assert_eq!(
        std::fs::read_to_string(worktree.join("src/main.c")).unwrap(),
        "int main(void);\n",
        "the Effort started from the folder as it is now"
    );

    // What the Snapshot doesn't cover is linked in, readable, and out of git's sight.
    assert!(is_link(&worktree.join("vendor")));
    // The Local Tracker writes under `docs/efforts`, so only the rest of `docs` is linked.
    assert!(is_link(&worktree.join("docs/api")));
    assert!(!worktree.join(".svn").exists());
    assert_eq!(
        std::fs::read_to_string(worktree.join("vendor/lib.c")).unwrap(),
        "int lib;\n"
    );
    // A file can't be a junction, but a file the Snapshot doesn't cover is there all the same.
    assert_eq!(
        std::fs::read_to_string(worktree.join("build.xml")).unwrap(),
        "<project/>\n"
    );
    assert_eq!(git(worktree, &["status", "--porcelain"]), "");

    // Claude Code runs in the Worktree, its file tools barred from the links.
    let grill = session_of(effort.id, kind::GRILL).await;
    let denied = eventually("Claude Code to say what it may not do", async || {
        transcript(grill.id)
            .await
            .iter()
            .filter_map(|event| event.data["text"].as_str())
            .find(|text| text.starts_with("denied "))
            .map(str::to_owned)
    })
    .await;
    for rule in [
        "Edit(./vendor/**)",
        "Write(./vendor/**)",
        "Edit(./docs/api/**)",
        "Write(./docs/api/**)",
        "Edit(./build.xml)",
        "Write(./build.xml)",
    ] {
        assert!(denied.contains(rule), "{denied}");
    }
    assert!(denied.contains("Bash(git push *)"), "{denied}");
    assert!(!denied.contains("./src/"), "{denied}");

    // The Change holds the Effort's own work and none of the links.
    std::fs::write(worktree.join("src/greet.c"), "void greet(void);\n").unwrap();
    let (_, files) = patch_and_files(app.get(format!("/efforts/{}/change", effort.id)).await.json());
    let paths: Vec<&str> = files
        .as_array()
        .unwrap()
        .iter()
        .map(|file| file["path"].as_str().unwrap())
        .collect();
    assert_eq!(paths, ["src/greet.c"]);

    assert_eq!(files_in(&folder.path), folder.files, "nothing appeared in the folder");
}

#[laravel::test]
async fn a_folder_projects_effort_runs_its_tickets_and_gates_in_worktrees_and_reaches_the_merge_stage(
    app: Application,
) {
    let (effort, folder) = start_folder_effort(
        &app,
        "folder-tickets",
        "snapshot:\n  paths: [src]\nparallel_tickets: 2\n",
    )
    .await;

    through_tickets(&app, &effort, json!([ticket("Greeting", &[])])).await;
    advance(&app, &effort, stage::IMPLEMENT).await;

    let ticket = ticket_in_state(effort.id, 1, ticket_state::STUCK).await;
    let ticket_worktree = ticket.worktree_path.clone().unwrap();
    assert!(!Path::new(&ticket_worktree).starts_with(&folder.path));
    assert!(is_link(&Path::new(&ticket_worktree).join("vendor")));

    commit_file(&ticket_worktree, "src/greet.c", "void greet(void);\n");
    git(Path::new(&ticket_worktree), &["log", "-1", "--name-only", "--format="])
        .lines()
        .for_each(|file| assert_eq!(file, "src/greet.c"));
    finish_work(&app, &ticket).await;
    let ticket = ticket_in_state(effort.id, 1, ticket_state::DONE).await;

    let ticket_runs = GateRun::query()
        .filter(GateRun::ticket_id.eq(ticket.id))
        .get()
        .await
        .unwrap();
    assert_eq!(ticket_runs.len(), 1);
    assert_eq!(ticket_runs[0].status, "passed");
    eventually("the Ticket's Worktree to be removed", async || {
        (!Path::new(&ticket_worktree).exists()).then_some(())
    })
    .await;
    assert_eq!(
        std::fs::read_to_string(folder.path.join("vendor/lib.c")).unwrap(),
        "int lib;\n",
        "removing the Worktree left what its links pointed at alone"
    );

    let (_, files) = patch_and_files(app.get(format!("/tickets/{}/change", ticket.id)).await.json());
    assert_eq!(files.as_array().unwrap().len(), 1, "{files}");
    assert_eq!(files[0]["path"], "src/greet.c");

    advance(&app, &effort, stage::REVIEW).await;
    let reviewer = session_of(effort.id, kind::REVIEW).await;
    session_in_state(reviewer.id, state::IDLE).await;
    call_tool(
        &app,
        &reviewer,
        "submit_review",
        json!({ "summary": "Fine.", "findings": [] }),
    )
    .await;

    advance(&app, &effort, stage::GATES).await;
    eventually("the Merge Gate to pass", async || {
        GateRun::first_where(GateRun::trigger.eq("merge") & GateRun::status.eq("passed"))
            .await
            .unwrap()
    })
    .await;
    settled(effort.id).await;
    advance(&app, &effort, stage::MERGE).await;

    let (_, files) = patch_and_files(app.get(format!("/efforts/{}/change", effort.id)).await.json());
    let paths: Vec<&str> = files
        .as_array()
        .unwrap()
        .iter()
        .map(|file| file["path"].as_str().unwrap())
        .collect();
    assert!(paths.contains(&"src/greet.c"), "{paths:?}");
    assert!(
        paths
            .iter()
            .all(|path| !path.starts_with("vendor") && !path.starts_with("docs/api")),
        "{paths:?}"
    );

    assert_eq!(files_in(&folder.path), folder.files, "nothing appeared in the folder");
}

#[laravel::test]
async fn ending_a_folder_projects_effort_removes_its_worktrees_links_and_branches_and_leaves_the_folder_alone(
    app: Application,
) {
    let (effort, folder) =
        start_folder_effort(&app, "folder-end", "snapshot:\n  paths: [src]\nparallel_tickets: 2\n").await;
    through_tickets(&app, &effort, json!([ticket("Greeting", &[])])).await;
    advance(&app, &effort, stage::IMPLEMENT).await;
    let ticket = ticket_in_state(effort.id, 1, ticket_state::STUCK).await;
    let ticket_worktree = ticket.worktree_path.clone().unwrap();
    std::fs::write(
        Path::new(&ticket_worktree).join("src/main.c"),
        "changed in the Ticket\n",
    )
    .unwrap();

    app.delete(format!("/efforts/{}", effort.id)).await.assert_redirect();
    let ended = settled(effort.id).await;

    assert_eq!(ended.error, None);
    assert!(!Path::new(&effort.worktree_path).exists());
    assert!(!Path::new(&ticket_worktree).exists());
    let project = Project::find_or_fail(effort.project_id).await.unwrap();
    let git_dir = project.git_dir.as_deref().unwrap();
    assert_eq!(
        git(
            Path::new(git_dir),
            &["--git-dir", git_dir, "branch", "--list", "loom/*"]
        ),
        ""
    );
    assert_eq!(files_in(&folder.path), folder.files, "the folder is untouched");
}

/// Moves a Folder Project's Effort to its Merge Stage, its work committed, its write-up handed
/// over and its Merge Gate passed: it adds `src/greet.c` and rewrites `src/main.c`.
async fn folder_ready_to_merge(app: &Application, name: &str, main_c: Option<&str>) -> (Effort, Folder, Project) {
    let (effort, folder) = start_folder_effort(app, name, "snapshot:\n  paths: [src]\n").await;
    let project = Project::find_or_fail(effort.project_id).await.unwrap();

    std::fs::write(
        Path::new(&effort.worktree_path).join("src/greet.c"),
        "void greet(void);\n",
    )
    .unwrap();
    match main_c {
        Some(contents) => std::fs::write(Path::new(&effort.worktree_path).join("src/main.c"), contents).unwrap(),
        None => std::fs::remove_file(Path::new(&effort.worktree_path).join("src/main.c")).unwrap(),
    }
    git(Path::new(&effort.worktree_path), &["add", "-A"]);
    git(Path::new(&effort.worktree_path), &["commit", "-q", "-m", "greet"]);
    update!(Effort::query().filter(Effort::id.eq(effort.id)) {
        stage: stage::MERGE,
        spec_body: "## Problem Statement\n\nNo greeting.",
        pr_title: "Greet the user",
        pr_body: "Says hello.",
    })
    .await
    .unwrap();
    app::factory::efforts::run_merge_gates(effort.id).await.unwrap();
    settled(effort.id).await;

    app.get(format!("/efforts/{}", effort.id))
        .await
        .assert_inertia()
        .equals("effort.merge_blocked", Value::Null);

    (Effort::find_or_fail(effort.id).await.unwrap(), folder, project)
}

fn loom_git(project: &Project, arguments: &[&str]) -> String {
    let git_dir = project.git_dir.as_deref().unwrap();

    git(Path::new(git_dir), &[&["--git-dir", git_dir], arguments].concat())
}

async fn merge_runs(effort_id: i64) -> Vec<GateRun> {
    GateRun::query()
        .filter(GateRun::effort_id.eq(effort_id) & GateRun::trigger.eq("merge"))
        .order_by(GateRun::id.asc())
        .get()
        .await
        .unwrap()
}

#[laravel::test]
async fn a_folder_projects_merge_writes_exactly_the_efforts_change_into_the_folder_and_keeps_the_users_edits(
    app: Application,
) {
    let (effort, folder, project) = folder_ready_to_merge(&app, "folder-merge", None).await;
    let gated = merge_runs(effort.id).await.len();

    // The user works on in the folder meanwhile.
    std::fs::write(folder.path.join("src/notes.txt"), "My notes.\n").unwrap();
    std::fs::write(folder.path.join("vendor/lib.c"), "int lib = 2;\n").unwrap();

    app.post(format!("/efforts/{}/merge", effort.id))
        .await
        .assert_redirect();
    let merged = settled(effort.id).await;

    assert_eq!(merged.error, None);
    assert_eq!(merged.stage, stage::DONE);

    let mut expected: Vec<(String, String)> = folder
        .files
        .iter()
        .filter(|(file, _)| file != "src/main.c" && file != "vendor/lib.c")
        .cloned()
        .chain([
            ("src/greet.c".to_owned(), "void greet(void);\n".to_owned()),
            ("src/notes.txt".to_owned(), "My notes.\n".to_owned()),
            ("vendor/lib.c".to_owned(), "int lib = 2;\n".to_owned()),
        ])
        .collect();
    let spec = format!("docs/efforts/{}/spec.md", effort.slug);
    let landed = files_in(&folder.path);
    let landed_spec = landed.iter().find(|(file, _)| *file == spec).expect("the Spec's file");
    assert!(landed_spec.1.contains("\nstatus: merged\n"), "{}", landed_spec.1);
    expected.push(landed_spec.clone());
    expected.sort();
    assert_eq!(landed, expected);
    assert!(!folder.path.join(".git").exists());

    // The Merge Gate ran again on the Effort with the user's edits merged in.
    let runs = merge_runs(effort.id).await;
    assert_eq!(runs.len(), gated + 1);
    let rerun = runs.last().unwrap();
    assert_eq!(rerun.status, "passed");
    let sha = rerun.head_sha.clone().unwrap();
    assert_eq!(
        loom_git(&project, &["rev-list", "--parents", "-n", "1", &sha])
            .split(' ')
            .count(),
        3,
        "a merge commit"
    );
    assert!(loom_git(&project, &["ls-tree", "-r", "--name-only", &sha]).contains("src/notes.txt"));

    assert!(!Path::new(&effort.worktree_path).exists());
    assert_eq!(loom_git(&project, &["branch", "--list", "loom/*"]), "");
    assert_eq!(loom_git(&project, &["worktree", "list"]).lines().count(), 1);

    let patch = merged.frozen_patch.clone().expect("the Change frozen");
    assert!(patch.contains("+++ b/src/greet.c"), "{patch}");
    assert!(!patch.contains("notes.txt"), "{patch}");

    app.get(format!("/efforts/{}", effort.id))
        .await
        .assert_inertia()
        .equals("project.folder", true)
        .equals("effort.pr.message", "Greet the user\n\nSays hello.");
}

#[laravel::test]
async fn a_conflicting_edit_in_the_folder_goes_to_a_session_and_the_folder_waits_for_it(app: Application) {
    let (effort, folder, _) =
        folder_ready_to_merge(&app, "folder-conflict", Some("int main(void) { greet(); }\n")).await;
    std::fs::write(folder.path.join("src/main.c"), "int main(int argc);\n").unwrap();
    let before = files_in(&folder.path);

    app.post(format!("/efforts/{}/merge", effort.id))
        .await
        .assert_redirect();
    let stopped = settled(effort.id).await;

    assert_eq!(stopped.stage, stage::MERGE);
    assert!(
        stopped.error.as_deref().is_some_and(|error| error.contains("conflict")),
        "{stopped:?}"
    );
    assert_eq!(files_in(&folder.path), before, "the folder is untouched");
    let fixer = session_of(effort.id, kind::FIX).await;
    assert_eq!(fixer.cwd, effort.worktree_path);
    let prompt = transcript(fixer.id).await[0].data["text"].as_str().unwrap().to_owned();
    assert!(prompt.contains("`git merge main`"), "{prompt}");

    // The Session resolves the conflict as an agent would.
    let worktree = Path::new(&effort.worktree_path);
    let conflicted = std::process::Command::new("git")
        .args(["merge", "main"])
        .current_dir(worktree)
        .output()
        .unwrap();
    assert!(!conflicted.status.success());
    std::fs::write(worktree.join("src/main.c"), "int main(int argc) { greet(); }\n").unwrap();
    git(worktree, &["add", "-A"]);
    git(worktree, &["commit", "-q", "--no-edit"]);
    session_in_state(fixer.id, state::IDLE).await;
    call_tool(&app, &fixer, "finish_work", json!({ "summary": "Resolved." })).await;
    settled(effort.id).await;
    assert_eq!(
        files_in(&folder.path),
        before,
        "the folder is untouched until the Merge"
    );

    app.get(format!("/efforts/{}", effort.id))
        .await
        .assert_inertia()
        .equals("effort.merge_blocked", Value::Null);
    app.post(format!("/efforts/{}/merge", effort.id))
        .await
        .assert_redirect();
    let merged = settled(effort.id).await;

    assert_eq!(merged.error, None);
    assert_eq!(merged.stage, stage::DONE);
    assert_eq!(
        std::fs::read_to_string(folder.path.join("src/main.c")).unwrap(),
        "int main(int argc) { greet(); }\n"
    );
}

#[laravel::test]
async fn a_folder_projects_merge_stops_for_a_retry_when_the_folder_changes_after_its_snapshot(app: Application) {
    let (effort, folder, _) = folder_ready_to_merge(&app, "folder-race", None).await;
    // The Merge Gate stands in for the user, editing the folder while the Merge runs.
    let root = folder.path.display().to_string().replace('\\', "/");
    std::fs::write(
        folder.path.join(".loom/gates/final.yaml"),
        format!(
            "when: merge\nrun: node -e \"const fs=require('fs');const d='{root}/';if(fs.existsSync(d+'armed'))fs.renameSync(d+'armed',d+'src/race.txt')\"\n"
        ),
    )
    .unwrap();
    std::fs::write(folder.path.join("armed"), "Raced.\n").unwrap();
    std::fs::write(folder.path.join("src/notes.txt"), "My notes.\n").unwrap();

    app.post(format!("/efforts/{}/merge", effort.id))
        .await
        .assert_redirect();
    let stopped = settled(effort.id).await;

    assert_eq!(stopped.stage, stage::MERGE);
    assert!(
        stopped.error.as_deref().is_some_and(|error| error.contains("retry")),
        "{stopped:?}"
    );
    assert!(folder.path.join("src/race.txt").exists());
    assert!(!folder.path.join("src/greet.c").exists(), "Loom wrote nothing");
    assert!(folder.path.join("src/main.c").exists());
    assert!(Path::new(&effort.worktree_path).exists());

    app.post(format!("/efforts/{}/merge", effort.id))
        .await
        .assert_redirect();
    let merged = settled(effort.id).await;

    assert_eq!(merged.error, None);
    assert_eq!(merged.stage, stage::DONE);
    assert!(folder.path.join("src/greet.c").exists());
    assert!(!folder.path.join("src/main.c").exists());
    assert_eq!(
        std::fs::read_to_string(folder.path.join("src/race.txt")).unwrap(),
        "Raced.\n"
    );
}

#[laravel::test]
async fn dismissing_an_efforts_error_clears_it_for_good(app: Application) {
    let effort = start_effort(&app, "dismiss-error", &[]).await;
    update!(Effort::query().filter(Effort::id.eq(effort.id)) { error: "Merging failed: conflict" })
        .await
        .unwrap();

    app.delete(format!("/efforts/{}/error", effort.id))
        .await
        .assert_redirect();

    let dismissed = Effort::find_or_fail(effort.id).await.unwrap();
    assert_eq!(dismissed.error, None);
    assert_eq!(dismissed.busy, None);
}

async fn deleted(effort_id: i64) {
    eventually("Loom to forget the Effort", async || {
        Effort::find(effort_id).await.unwrap().is_none().then_some(())
    })
    .await
}

#[laravel::test]
async fn deleting_a_live_effort_ends_it_and_forgets_it_for_good(app: Application) {
    let effort = start_effort(&app, "delete", &[]).await;

    through_tickets(&app, &effort, json!([ticket("Greeting text", &[])])).await;
    advance(&app, &effort, stage::IMPLEMENT).await;
    let ticket = ticket_in_state(effort.id, 1, ticket_state::STUCK).await;
    let ticket_worktree = ticket.worktree_path.clone().unwrap();
    let sessions: Vec<i64> = Session::query()
        .filter(Session::effort_id.eq(effort.id))
        .get()
        .await
        .unwrap()
        .iter()
        .map(|session| session.id)
        .collect();
    assert!(!sessions.is_empty());

    app.post(format!("/efforts/{}/deletion", effort.id))
        .header("Referer", format!("/tickets/{}/change", ticket.id))
        .await
        .assert_redirect_to(format!("/projects/{}", effort.project_id));
    deleted(effort.id).await;

    assert!(!Path::new(&effort.worktree_path).exists());
    assert!(!Path::new(&ticket_worktree).exists());
    let project = Project::find_or_fail(effort.project_id).await.unwrap();
    assert_eq!(git(Path::new(&project.path), &["branch", "--list", "loom/*"]), "");

    for session_id in sessions {
        assert!(Session::find(session_id).await.unwrap().is_none());
        assert!(transcript(session_id).await.is_empty());
        assert!(!app.resolve::<SessionHub>().await.is_running(session_id));
    }
    assert_eq!(
        Ticket::query()
            .filter(Ticket::effort_id.eq(effort.id))
            .count()
            .await
            .unwrap(),
        0
    );
    assert_eq!(
        Draft::query()
            .filter(Draft::effort_id.eq(effort.id))
            .count()
            .await
            .unwrap(),
        0
    );
    app.get(format!("/efforts/{}", effort.id)).await.assert_not_found();

    app.get(format!("/projects/{}", effort.project_id))
        .await
        .assert_inertia()
        .equals("efforts", json!([]))
        .equals("sidebar.projects.0.efforts", json!([]));
}

#[laravel::test]
async fn deleting_an_ended_effort_from_another_page_stays_on_that_page(app: Application) {
    let effort = start_effort(&app, "delete-ended", &[]).await;
    app.delete(format!("/efforts/{}", effort.id)).await.assert_redirect();
    assert!(settled(effort.id).await.ended_at.is_some());

    app.post(format!("/efforts/{}/deletion", effort.id))
        .header("Referer", format!("/projects/{}", effort.project_id))
        .await
        .assert_redirect_to(format!("/projects/{}", effort.project_id));

    assert!(Effort::find(effort.id).await.unwrap().is_none());
}

#[laravel::test]
async fn deleting_an_effort_from_one_of_its_sessions_goes_to_its_project(app: Application) {
    let effort = start_effort(&app, "delete-from-session", &[]).await;
    let grill = session_of(effort.id, kind::GRILL).await;
    app.delete(format!("/efforts/{}", effort.id)).await.assert_redirect();
    settled(effort.id).await;

    app.post(format!("/efforts/{}/deletion", effort.id))
        .header(
            "Referer",
            format!("http://localhost/sessions/{}?panel=change", grill.id),
        )
        .await
        .assert_redirect_to(format!("/projects/{}", effort.project_id));
}

#[laravel::test]
async fn a_busy_effort_is_not_deleted(app: Application) {
    let effort = start_effort(&app, "delete-busy", &[]).await;
    update!(Effort::query().filter(Effort::id.eq(effort.id)) { busy: "Merging" })
        .await
        .unwrap();

    let response = app
        .post(format!("/efforts/{}/deletion", effort.id))
        .header("Referer", format!("/efforts/{}", effort.id))
        .follow_redirects()
        .await;

    assert_eq!(
        response.assert_inertia().page().flash["error"],
        "Loom is still busy with this Effort."
    );
    assert!(Effort::find(effort.id).await.unwrap().is_some());
}

#[laravel::test]
async fn a_merged_effort_waiting_for_a_release_is_flagged_and_can_be_deleted(app: Application) {
    let started = start_effort(&app, "delete-merged", &[]).await;
    let project = started.project_id;
    let merged = create!(Effort {
        user_id: started.user_id,
        project_id: project,
        title: "Merged",
        idea: "",
        slug: "merged",
        branch: "loom/merged",
        worktree_path: "",
        stage: stage::DONE,
        pr_number: 7,
    })
    .await
    .unwrap();

    app.get(format!("/projects/{project}"))
        .await
        .assert_inertia()
        .equals("sidebar.projects.0.efforts.0.unreleased", true);

    app.post(format!("/efforts/{}/deletion", merged.id))
        .await
        .assert_redirect();

    assert!(Effort::find(merged.id).await.unwrap().is_none());
}

#[laravel::test]
async fn a_blocked_effort_whose_blocker_is_deleted_may_start_with_a_notice(app: Application) {
    let blocker = start_effort(&app, "delete-blocker", &[]).await;
    let blocked = create!(Effort {
        user_id: blocker.user_id,
        project_id: blocker.project_id,
        title: "Waits",
        idea: "",
        slug: "waits",
        branch: "loom/waits",
        worktree_path: "",
        stage: stage::GRILL,
        route: route::QUICK,
        blocked: true,
        blocked_by: json!([blocker.id]),
    })
    .await
    .unwrap();

    app.post(format!("/efforts/{}/deletion", blocker.id))
        .await
        .assert_redirect();
    deleted(blocker.id).await;

    app.get(format!("/efforts/{}", blocked.id))
        .await
        .assert_inertia()
        .equals("effort.startable", true)
        .equals("effort.blocked_by", json!([]))
        .equals("effort.notices", json!(["An Effort this one waited on was deleted."]));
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
        idea: "",
        slug: (title.to_lowercase().replace(|c: char| !c.is_alphanumeric(), "-")),
        branch: (format!(
            "loom/{}",
            title.to_lowercase().replace(|c: char| !c.is_alphanumeric(), "-")
        )),
        worktree_path: "",
        route: route::FULL,
        stage: stage::MERGE,
    })
    .await
    .unwrap()
}

#[laravel::test(app = served)]
async fn effort_lists_carry_only_the_users_own_efforts(app: Application) {
    let ada = user("Ada").await;
    let grace = user("Grace").await;
    let project = create!(Project {
        name: "widgets",
        path: "C:/widgets"
    })
    .await
    .unwrap();
    effort_of(&ada, &project, "Ada's effort").await;
    effort_of(&grace, &project, "Grace's effort").await;

    app.get(format!("/projects/{}", project.id))
        .acting_as(&ada)
        .await
        .assert_inertia()
        .has_count("sidebar.projects.0.efforts", 1)
        .equals("sidebar.projects.0.efforts.0.title", "Ada's effort")
        .has_count("efforts", 1)
        .equals("efforts.0.title", "Ada's effort");

    app.get("/projects")
        .acting_as(&grace)
        .await
        .assert_inertia()
        .equals("projects.0.efforts_count", 1);
}

#[laravel::test(app = served)]
async fn another_users_effort_is_not_found_on_show_and_on_every_action(app: Application) {
    let ada = user("Ada").await;
    let grace = user("Grace").await;
    let project = create!(Project {
        name: "widgets",
        path: "C:/widgets"
    })
    .await
    .unwrap();
    let theirs = effort_of(&grace, &project, "Grace's effort").await;
    update!(Effort::query().filter(Effort::id.eq(theirs.id)) { error: "Push failed" })
        .await
        .unwrap();
    let session = create!(Session {
        user_id: grace.id,
        project_id: project.id,
        effort_id: theirs.id,
        kind: kind::GRILL,
        title: "Spec",
        cwd: "C:/widgets",
        claude_session_id: (laravel::str::uuid().to_string()),
        mcp_token: (laravel::str::random(16)),
        state: state::NEEDS_YOU,
        permission_mode: "default",
    })
    .await
    .unwrap();
    let draft = create!(Draft {
        effort_id: theirs.id,
        session_id: session.id,
        kind: "spec",
        status: "pending",
        payload: (json!({ "title": "Greeting", "body": "Say hello." })),
    })
    .await
    .unwrap();
    let ticket = create!(Ticket {
        effort_id: theirs.id,
        position: 1,
        title: "Greet",
        what_to_build: "",
        acceptance_criteria: (json!([])),
        blocked_by: (json!([])),
        state: ticket_state::PENDING,
    })
    .await
    .unwrap();
    let waiting_point = create!(WaitingPoint {
        session_id: session.id,
        kind: "permission",
        status: "pending",
        payload: (json!({})),
    })
    .await
    .unwrap();
    let effort = format!("/efforts/{}", theirs.id);

    app.get(&effort).acting_as(&ada).await.assert_not_found();
    app.get(format!("{effort}/change"))
        .acting_as(&ada)
        .await
        .assert_not_found();
    app.post(format!("{effort}/advance"))
        .acting_as(&ada)
        .json(json!({ "stage": "review" }))
        .await
        .assert_not_found();
    app.put(format!("{effort}/bump"))
        .acting_as(&ada)
        .json(json!({ "bump": "major" }))
        .await
        .assert_not_found();
    app.post(format!("{effort}/gate-runs"))
        .acting_as(&ada)
        .await
        .assert_not_found();
    app.post(format!("{effort}/fixes"))
        .acting_as(&ada)
        .json(json!({ "source": "review" }))
        .await
        .assert_not_found();
    app.post(format!("{effort}/merge"))
        .acting_as(&ada)
        .await
        .assert_not_found();
    app.post(format!("{effort}/start"))
        .acting_as(&ada)
        .await
        .assert_not_found();
    app.post(format!("{effort}/retros"))
        .acting_as(&ada)
        .await
        .assert_not_found();
    app.delete(format!("{effort}/error"))
        .acting_as(&ada)
        .await
        .assert_not_found();
    app.put(format!("/drafts/{}", draft.id))
        .acting_as(&ada)
        .json(json!({ "decision": "approve" }))
        .await
        .assert_not_found();
    app.get(format!("/tickets/{}/change", ticket.id))
        .acting_as(&ada)
        .await
        .assert_not_found();
    app.put(format!("/waiting-points/{}", waiting_point.id))
        .acting_as(&ada)
        .json(json!({ "decision": "allow" }))
        .await
        .assert_not_found();
    app.delete(&effort).acting_as(&ada).await.assert_not_found();
    app.post(format!("{effort}/deletion"))
        .acting_as(&ada)
        .await
        .assert_not_found();

    let kept = Effort::find_or_fail(theirs.id).await.unwrap();
    assert_eq!(
        (kept.stage.as_str(), kept.error.as_deref(), kept.bump),
        (stage::MERGE, Some("Push failed"), None)
    );
    assert_eq!(kept.ended_at, None);
    assert_eq!(Draft::find_or_fail(draft.id).await.unwrap().status, "pending");
    assert!(
        GateRun::query()
            .filter(GateRun::effort_id.eq(theirs.id))
            .get()
            .await
            .unwrap()
            .is_empty()
    );
    assert!(
        Retro::query()
            .filter(Retro::effort_id.eq(theirs.id))
            .get()
            .await
            .unwrap()
            .is_empty()
    );
}

#[laravel::test(app = served)]
async fn a_served_user_drives_their_own_effort(app: Application) {
    let ada = user("Ada").await;
    let path = repository("own-effort");
    app.post("/projects")
        .acting_as(&ada)
        .json(json!({ "path": path.display().to_string() }))
        .await
        .assert_redirect();
    let project = Project::query().first().await.unwrap().expect("a Project");

    app.post(format!("/projects/{}/efforts", project.id))
        .acting_as(&ada)
        .json(json!({ "title": "Add a greeting", "idea": "Say hello.", "route": "full" }))
        .await
        .assert_redirect();
    let effort = Effort::query().first().await.unwrap().expect("an Effort");
    let grill = session_in_state(session_of(effort.id, kind::GRILL).await.id, state::IDLE).await;

    app.get(format!("/efforts/{}", effort.id))
        .acting_as(&ada)
        .await
        .assert_inertia()
        .component("Efforts/Show")
        .equals("effort.title", "Add a greeting");
    app.get(format!("/efforts/{}/change", effort.id))
        .acting_as(&ada)
        .await
        .assert_ok();
    app.get(format!("/sessions/{}", grill.id))
        .acting_as(&ada)
        .await
        .assert_ok();
    app.put(format!("/efforts/{}/bump", effort.id))
        .acting_as(&ada)
        .json(json!({ "bump": "minor" }))
        .await
        .assert_redirect();
    app.post(format!("/efforts/{}/advance", effort.id))
        .acting_as(&ada)
        .json(json!({ "stage": "spec" }))
        .await
        .assert_redirect();
    assert_eq!(Effort::find_or_fail(effort.id).await.unwrap().stage, stage::SPEC);
    assert_eq!(last_message_to(grill.id).await, "/loom:to-spec");

    app.delete(format!("/efforts/{}", effort.id))
        .acting_as(&ada)
        .await
        .assert_redirect();
    assert!(settled(effort.id).await.ended_at.is_some());
}

#[laravel::test(app = served)]
async fn a_served_users_effort_commits_carry_their_name_and_email(app: Application) {
    let ada = user("Ada").await;
    let path = repository("authored");
    app.post("/projects")
        .acting_as(&ada)
        .json(json!({ "path": path.display().to_string() }))
        .await
        .assert_redirect();
    let project = Project::query().first().await.unwrap().expect("a Project");
    app.post(format!("/projects/{}/efforts", project.id))
        .acting_as(&ada)
        .json(json!({ "title": "Add a greeting", "idea": "Say hello.", "route": "full" }))
        .await
        .assert_redirect();
    let effort = Effort::query().first().await.unwrap().expect("an Effort");
    let grill = session_in_state(session_of(effort.id, kind::GRILL).await.id, state::IDLE).await;

    app.post(format!("/efforts/{}/advance", effort.id))
        .acting_as(&ada)
        .json(json!({ "stage": "spec" }))
        .await
        .assert_redirect();
    session_in_state(grill.id, state::IDLE).await;
    call_tool(
        &app,
        &grill,
        "submit_spec",
        json!({ "title": "Greeting", "body": "No greeting." }),
    )
    .await;
    let draft = pending_draft(effort.id, "spec").await;
    app.put(format!("/drafts/{}", draft.id))
        .acting_as(&ada)
        .json(json!({ "decision": "approve" }))
        .await
        .assert_redirect();
    let effort = settled(effort.id).await;
    assert_eq!(effort.error, None);

    assert_eq!(
        git(
            Path::new(&effort.worktree_path),
            &["log", "-1", "--format=%an <%ae>, %cn <%ce>: %s"]
        ),
        "Ada <ada@example.com>, Ada <ada@example.com>: docs: publish the Spec of Greeting"
    );
}
