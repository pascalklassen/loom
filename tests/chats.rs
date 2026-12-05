mod support;

use app::models::session::state;
use app::models::{ChangedFile, Project, Session, WaitingPoint};
use app::sessions::SessionHub;
use laravel::model::create;
use laravel::testing::prelude::*;
use serde_json::Value;
use support::{call_tool, eventually, kinds, latest_session, repository, session_in_state, transcript};

async fn start_chat(app: &Application, prompt: &str) -> Session {
    app.post("/chats")
        .json(json!({ "prompt": prompt }))
        .await
        .assert_redirect();

    latest_session().await
}

async fn pending_waiting_point(session_id: i64) -> WaitingPoint {
    eventually("a Waiting point", async || {
        WaitingPoint::first_where(WaitingPoint::session_id.eq(session_id) & WaitingPoint::status.eq("pending"))
            .await
            .unwrap()
    })
    .await
}

#[laravel::test]
async fn a_chat_records_what_was_said_and_ends_idle(app: Application) {
    let chat = start_chat(&app, "hello there").await;

    assert_eq!(chat.title, "hello there");
    assert_eq!(chat.project_id, None);

    let chat = session_in_state(chat.id, state::IDLE).await;
    let events = transcript(chat.id).await;

    assert_eq!(kinds(chat.id).await, ["user", "assistant_text", "result"]);
    assert_eq!(events[1].data["text"], "echo: hello there");
    assert!(chat.claude_started);
    assert_eq!(chat.last_seq, 3);
}

/// The fake Claude Code answers "which model" with the model and Reasoning level it runs at.
async fn reported_model(session_id: i64, nth: usize) -> String {
    eventually("Claude Code to say which model it runs", async || {
        transcript(session_id)
            .await
            .iter()
            .filter_map(|event| event.data["text"].as_str())
            .filter(|text| text.starts_with("running "))
            .nth(nth)
            .map(str::to_owned)
    })
    .await
}

#[laravel::test]
async fn a_chat_runs_at_the_model_and_reasoning_level_it_was_started_with(app: Application) {
    app.post("/chats")
        .json(json!({ "prompt": "which model", "model": "opus", "reasoning_level": "max" }))
        .await
        .assert_redirect();
    let chat = latest_session().await;

    assert_eq!(reported_model(chat.id, 0).await, "running opus at max");
    assert_eq!(chat.reasoning_level.as_deref(), Some("max"));
}

#[laravel::test]
async fn switching_model_between_turns_carries_on_the_same_conversation_and_says_so(app: Application) {
    app.post("/chats")
        .json(json!({ "prompt": "which model", "model": "sonnet", "reasoning_level": "low" }))
        .await
        .assert_redirect();
    let chat = latest_session().await;
    assert_eq!(reported_model(chat.id, 0).await, "running sonnet at low");
    session_in_state(chat.id, state::IDLE).await;

    app.put(format!("/sessions/{}/model", chat.id))
        .json(json!({ "model": "opus", "reasoning_level": "high" }))
        .await
        .assert_redirect();
    app.post(format!("/sessions/{}/messages", chat.id))
        .json(json!({ "text": "which model now" }))
        .await
        .assert_redirect();

    assert_eq!(reported_model(chat.id, 1).await, "running opus at high");

    let notices: Vec<String> = transcript(chat.id)
        .await
        .iter()
        .filter(|event| event.kind == "notice")
        .map(|event| event.data["text"].as_str().unwrap().to_owned())
        .collect();
    assert_eq!(notices, ["Switched to Opus · high."]);
}

#[laravel::test]
async fn a_session_keeps_its_model_while_a_turn_is_working(app: Application) {
    let chat = start_chat(&app, "hang forever").await;
    session_in_state(chat.id, state::WORKING).await;

    app.put(format!("/sessions/{}/model", chat.id))
        .json(json!({ "model": "opus", "reasoning_level": "high" }))
        .await
        .assert_redirect();

    assert_eq!(Session::find_or_fail(chat.id).await.unwrap().model, None);
}

#[laravel::test]
async fn a_chat_refuses_a_reasoning_level_claude_code_doesnt_know(app: Application) {
    app.post("/chats")
        .json(json!({ "prompt": "hello", "reasoning_level": "extreme" }))
        .await
        .assert_invalid(&["reasoning_level"]);
}

#[laravel::test]
async fn a_chat_needs_a_message_or_a_skill(app: Application) {
    app.post("/chats")
        .json(json!({ "prompt": "" }))
        .await
        .assert_invalid(&["prompt"]);
}

#[laravel::test]
async fn a_skill_is_invoked_as_a_slash_command(app: Application) {
    app.post("/chats")
        .json(json!({ "prompt": "my plan", "skill": "loom:grilling" }))
        .await
        .assert_redirect();

    let chat = session_in_state(latest_session().await.id, state::IDLE).await;

    assert_eq!(transcript(chat.id).await[0].data["text"], "/loom:grilling my plan");
}

#[laravel::test]
async fn a_second_message_continues_the_same_conversation(app: Application) {
    let chat = start_chat(&app, "first").await;
    session_in_state(chat.id, state::IDLE).await;

    app.post(format!("/sessions/{}/messages", chat.id))
        .json(json!({ "text": "second" }))
        .await
        .assert_redirect();

    eventually("the second reply", async || {
        (transcript(chat.id).await.len() == 6).then_some(())
    })
    .await;
    session_in_state(chat.id, state::IDLE).await;

    assert_eq!(transcript(chat.id).await[4].data["text"], "echo: second");
}

#[laravel::test]
async fn a_permission_request_waits_for_the_user_and_allowing_it_lets_the_turn_finish(app: Application) {
    let chat = start_chat(&app, "this needs permission").await;
    let waiting_point = pending_waiting_point(chat.id).await;

    assert_eq!(
        session_in_state(chat.id, state::NEEDS_YOU).await.state,
        state::NEEDS_YOU
    );
    assert_eq!(waiting_point.payload["tool_name"], "Write");

    app.put(format!("/waiting-points/{}", waiting_point.id))
        .json(json!({ "decision": "allow" }))
        .await
        .assert_redirect();

    session_in_state(chat.id, state::IDLE).await;

    assert_eq!(
        kinds(chat.id).await,
        [
            "user",
            "tool_use",
            "waiting_point",
            "waiting_point_resolved",
            "tool_result",
            "assistant_text",
            "result"
        ]
    );
}

#[laravel::test]
async fn denying_a_permission_request_tells_claude_code_why(app: Application) {
    let chat = start_chat(&app, "this needs permission").await;
    let waiting_point = pending_waiting_point(chat.id).await;

    app.put(format!("/waiting-points/{}", waiting_point.id))
        .json(json!({ "decision": "deny", "message": "not that file" }))
        .await
        .assert_redirect();

    session_in_state(chat.id, state::IDLE).await;

    let events = transcript(chat.id).await;
    let result = events.iter().find(|event| event.kind == "tool_result").unwrap();

    assert_eq!(result.data["is_error"], true);
    assert!(
        result.data["content"]
            .as_str()
            .unwrap()
            .contains("Reason: not that file")
    );
}

#[laravel::test]
async fn claude_codes_own_question_is_answered_through_its_waiting_point(app: Application) {
    let chat = start_chat(&app, "please ask me something").await;
    let waiting_point = pending_waiting_point(chat.id).await;

    assert_eq!(waiting_point.kind, "question");

    app.put(format!("/waiting-points/{}", waiting_point.id))
        .json(json!({ "decision": "answer", "answers": { "Which color?": "Blue" } }))
        .await
        .assert_redirect();

    session_in_state(chat.id, state::IDLE).await;

    let events = transcript(chat.id).await;
    let result = events.iter().find(|event| event.kind == "tool_result").unwrap();

    assert!(
        result.data["content"]
            .as_str()
            .unwrap()
            .contains(r#""Which color?":"Blue""#)
    );
}

#[laravel::test]
async fn stopping_a_turn_withdraws_its_waiting_point_and_leaves_the_session_idle(app: Application) {
    let chat = start_chat(&app, "this needs permission").await;
    let waiting_point = pending_waiting_point(chat.id).await;

    app.post(format!("/sessions/{}/interrupt", chat.id))
        .await
        .assert_redirect();

    session_in_state(chat.id, state::IDLE).await;

    assert_eq!(
        WaitingPoint::find_or_fail(waiting_point.id).await.unwrap().status,
        "cancelled"
    );
}

#[laravel::test]
async fn a_session_whose_claude_code_dies_is_interrupted_and_resumes_on_the_next_message(app: Application) {
    let chat = start_chat(&app, "first").await;
    session_in_state(chat.id, state::IDLE).await;

    app.post(format!("/sessions/{}/messages", chat.id))
        .json(json!({ "text": "crash now" }))
        .await
        .assert_redirect();
    session_in_state(chat.id, state::INTERRUPTED).await;

    let events = transcript(chat.id).await;
    assert!(
        events.last().unwrap().data["text"]
            .as_str()
            .unwrap()
            .contains("simulated crash")
    );

    app.post(format!("/sessions/{}/messages", chat.id))
        .json(json!({ "text": "are you back" }))
        .await
        .assert_redirect();
    session_in_state(chat.id, state::IDLE).await;

    let texts: Vec<String> = transcript(chat.id)
        .await
        .iter()
        .filter(|event| event.kind == "assistant_text" || event.kind == "notice")
        .map(|event| event.data["text"].as_str().unwrap().to_owned())
        .collect();

    assert!(texts.contains(&"Resumed.".to_owned()), "{texts:?}");
    assert!(texts.contains(&"echo: are you back".to_owned()), "{texts:?}");
}

#[laravel::test]
async fn an_ended_session_takes_no_more_messages(app: Application) {
    let chat = start_chat(&app, "hello").await;
    session_in_state(chat.id, state::IDLE).await;

    app.delete(format!("/sessions/{}", chat.id))
        .await
        .assert_redirect_to("/");
    session_in_state(chat.id, state::ENDED).await;

    app.post(format!("/sessions/{}/messages", chat.id))
        .json(json!({ "text": "still there?" }))
        .await
        .assert_redirect();

    assert_eq!(kinds(chat.id).await, ["user", "assistant_text", "result"]);
}

#[laravel::test]
async fn a_question_round_is_shown_as_a_waiting_point_and_its_answers_go_back_as_a_message(app: Application) {
    let chat = start_chat(&app, "grill me").await;
    session_in_state(chat.id, state::IDLE).await;

    let result = call_tool(
        &app,
        &chat,
        "ask_questions",
        json!({ "questions": [
            { "title": "Storage", "body": "Where should data live?", "options": ["SQLite", "Postgres"], "recommendation": "SQLite" },
            { "title": "Auth", "body": "Do we need login?", "recommendation": "No" },
        ] }),
    )
    .await;

    assert_eq!(result["isError"], false);

    let waiting_point = pending_waiting_point(chat.id).await;
    assert_eq!(waiting_point.kind, "round");

    app.put(format!("/waiting-points/{}", waiting_point.id))
        .json(json!({ "decision": "answer", "round": [
            { "accepted": true, "answer": "" },
            { "accepted": false, "answer": "Passkeys" },
        ] }))
        .await
        .assert_redirect();

    eventually("the answers to reach Claude Code", async || {
        transcript(chat.id)
            .await
            .iter()
            .any(|event| {
                event.kind == "assistant_text"
                    && event.data["text"].as_str().unwrap().contains("Q2 - Auth: Passkeys")
                    && event.data["text"]
                        .as_str()
                        .unwrap()
                        .contains("Q1 - Storage: yes, your recommendation (SQLite)")
            })
            .then_some(())
    })
    .await;
}

#[laravel::test]
async fn a_chat_is_only_offered_the_tools_of_its_kind(app: Application) {
    let chat = start_chat(&app, "hello").await;

    let listed = app
        .post(format!("/api/mcp/{}", chat.mcp_token))
        .json(json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" }))
        .await;
    let tools: Vec<Value> = listed.json()["result"]["tools"].as_array().unwrap().clone();

    assert_eq!(tools.len(), 1);
    assert_eq!(tools[0]["name"], "ask_questions");

    let refused = call_tool(&app, &chat, "submit_spec", json!({ "title": "x", "body": "y" })).await;

    assert_eq!(refused["isError"], true);
}

#[laravel::test]
async fn the_mcp_endpoint_needs_a_sessions_token(app: Application) {
    app.post("/api/mcp/not-a-token")
        .json(json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" }))
        .await
        .assert_not_found();
}

#[laravel::test]
async fn a_long_idle_sessions_process_is_let_go_and_its_next_message_picks_the_conversation_up(app: Application) {
    let chat = start_chat(&app, "hello").await;
    session_in_state(chat.id, state::IDLE).await;

    let hub = app.resolve::<SessionHub>().await;
    assert!(hub.is_running(chat.id));

    app.tick("reap-idle-sessions").await.unwrap();
    assert!(
        hub.is_running(chat.id),
        "a Session that was just used keeps its process"
    );

    app.travel(31.minutes());
    app.tick("reap-idle-sessions").await.unwrap();

    assert!(!hub.is_running(chat.id));
    assert_eq!(session_in_state(chat.id, state::IDLE).await.state, state::IDLE);

    app.post(format!("/sessions/{}/messages", chat.id))
        .json(json!({ "text": "still there?" }))
        .await
        .assert_redirect();
    eventually("the reply after the process was let go", async || {
        transcript(chat.id)
            .await
            .iter()
            .any(|event| event.data["text"] == "echo: still there?")
            .then_some(())
    })
    .await;

    assert!(
        !kinds(chat.id).await.contains(&"notice".to_owned()),
        "letting an idle process go is not an interruption"
    );
}

#[laravel::test]
async fn a_file_claude_code_writes_then_edits_carries_its_patch_into_the_transcript(app: Application) {
    let chat = start_chat(&app, "write the notes, then edit the notes").await;
    session_in_state(chat.id, state::IDLE).await;

    let events = transcript(chat.id).await;
    let patches: Vec<&Value> = events
        .iter()
        .filter(|event| event.kind == "tool_result")
        .map(|event| &event.data["patch"])
        .collect();

    assert_eq!(patches.len(), 2);
    assert!(patches[0]["path"].as_str().unwrap().ends_with("notes.txt"));
    assert_eq!(
        patches[0]["hunks"],
        json!([{ "old_start": 0, "old_lines": 0, "new_start": 1, "new_lines": 3,
            "lines": ["+first", "+second", "+third"] }])
    );
    assert_eq!(
        patches[1]["hunks"],
        json!([{ "old_start": 1, "old_lines": 3, "new_start": 1, "new_lines": 3,
            "lines": [" first", "-second", "+SECOND", " third"] }])
    );
}

#[laravel::test]
async fn a_patch_too_large_to_show_is_left_out_of_the_transcript(app: Application) {
    let chat = start_chat(&app, "write a huge file").await;
    session_in_state(chat.id, state::IDLE).await;

    let events = transcript(chat.id).await;
    let result = events.iter().find(|event| event.kind == "tool_result").unwrap();

    assert_eq!(result.data["patch"], Value::Null);
    assert_eq!(result.data["patch_too_large"], true);
}

/// A Chat in a Project whose checkout holds `notes.txt` and a file Claude Code never touches.
async fn start_project_chat(app: &Application, prompt: &str) -> Session {
    let repository = repository("changes");
    std::fs::write(repository.join("notes.txt"), "first\nsecond\nthird\n").unwrap();
    std::fs::write(repository.join("mine.txt"), "edited by the user\n").unwrap();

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

    app.post("/chats")
        .json(json!({ "prompt": prompt, "project_id": project.id }))
        .await
        .assert_redirect();

    latest_session().await
}

#[laravel::test]
async fn the_session_page_lists_the_files_claude_code_changed(app: Application) {
    let chat = start_project_chat(&app, "edit the notes").await;
    session_in_state(chat.id, state::IDLE).await;

    app.get(format!("/sessions/{}", chat.id))
        .await
        .assert_inertia()
        .equals("changes.kept", true)
        .equals(
            "changes.files",
            json!([{ "path": "notes.txt", "status": "modified", "added": 1, "removed": 1, "too_large": false }]),
        );
}

#[laravel::test]
async fn editing_one_file_twice_yields_one_file_with_its_net_counts(app: Application) {
    let chat = start_project_chat(&app, "edit the notes, then change the ending").await;
    session_in_state(chat.id, state::IDLE).await;

    app.get(format!("/sessions/{}", chat.id)).await.assert_inertia().equals(
        "changes.files",
        json!([{ "path": "notes.txt", "status": "modified", "added": 2, "removed": 2, "too_large": false }]),
    );

    let file = ChangedFile::first_where(ChangedFile::session_id.eq(chat.id))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(file.before.as_deref(), Some("first\nsecond\nthird\n"));
    assert_eq!(file.after.as_deref(), Some("first\nSECOND\nTHIRD\n"));
}

#[laravel::test]
async fn a_file_claude_code_created_is_added(app: Application) {
    let chat = start_chat(&app, "write the notes, then edit the notes").await;
    session_in_state(chat.id, state::IDLE).await;

    app.get(format!("/sessions/{}", chat.id)).await.assert_inertia().equals(
        "changes.files",
        json!([{ "path": "notes.txt", "status": "added", "added": 3, "removed": 0, "too_large": false }]),
    );

    let file = ChangedFile::first_where(ChangedFile::session_id.eq(chat.id))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(file.before, None);
}

#[laravel::test]
async fn a_file_too_large_to_keep_is_listed_without_its_contents(app: Application) {
    let chat = start_chat(&app, "write a giant file").await;
    session_in_state(chat.id, state::IDLE).await;

    app.get(format!("/sessions/{}", chat.id))
        .await
        .assert_inertia()
        .equals("changes.files.0.path", "giant.txt")
        .equals("changes.files.0.status", "added")
        .equals("changes.files.0.too_large", true);

    let file = ChangedFile::first_where(ChangedFile::session_id.eq(chat.id))
        .await
        .unwrap()
        .unwrap();
    assert_eq!((file.before, file.after), (None, None));
}

#[laravel::test]
async fn a_session_from_before_loom_kept_changes_says_so(app: Application) {
    let session = create!(Session {
        kind: "chat",
        title: "Before Changes",
        cwd: "C:/somewhere",
        claude_session_id: (laravel::str::uuid().to_string()),
        mcp_token: (laravel::str::random(40)),
        state: state::IDLE,
        permission_mode: "default",
    })
    .await
    .unwrap();

    app.get(format!("/sessions/{}", session.id))
        .await
        .assert_inertia()
        .equals("changes.kept", false)
        .equals("changes.files", json!([]));
}

#[laravel::test]
async fn a_sessions_change_serves_each_files_before_and_after(app: Application) {
    let chat = start_project_chat(&app, "edit the notes").await;
    session_in_state(chat.id, state::IDLE).await;

    let response = app.get(format!("/sessions/{}/change", chat.id)).await;
    response.assert_ok();

    assert_eq!(
        response.json(),
        json!({ "files": [{
            "path": "notes.txt",
            "old_path": null,
            "status": "modified",
            "added": 1,
            "removed": 1,
            "too_large": false,
            "before": "first\nsecond\nthird\n",
            "after": "first\nSECOND\nthird\n",
        }] })
    );
}

#[laravel::test]
async fn a_created_file_in_a_sessions_change_has_no_before(app: Application) {
    let chat = start_chat(&app, "write the notes, then edit the notes").await;
    session_in_state(chat.id, state::IDLE).await;

    let file = app.get(format!("/sessions/{}/change", chat.id)).await.json()["files"][0].clone();

    assert_eq!(file["status"], "added");
    assert_eq!(file["before"], Value::Null);
    assert_eq!(file["after"], "first\nSECOND\nthird\n");
}

#[laravel::test]
async fn a_file_too_large_to_keep_comes_back_flagged_without_contents(app: Application) {
    let chat = start_chat(&app, "write a giant file").await;
    session_in_state(chat.id, state::IDLE).await;

    let file = app.get(format!("/sessions/{}/change", chat.id)).await.json()["files"][0].clone();

    assert_eq!(file["path"], "giant.txt");
    assert_eq!(file["too_large"], true);
    assert_eq!((&file["before"], &file["after"]), (&Value::Null, &Value::Null));
}

#[laravel::test]
async fn a_sessions_change_follows_its_next_edit(app: Application) {
    let chat = start_project_chat(&app, "edit the notes").await;
    session_in_state(chat.id, state::IDLE).await;

    app.post(format!("/sessions/{}/messages", chat.id))
        .json(json!({ "text": "change the ending" }))
        .await
        .assert_redirect();

    let file = eventually("the second edit in the Change", async || {
        let file = app.get(format!("/sessions/{}/change", chat.id)).await.json()["files"][0].clone();
        (file["after"] == "first\nSECOND\nTHIRD\n").then_some(file)
    })
    .await;
    assert_eq!(file["before"], "first\nsecond\nthird\n");
    assert_eq!((&file["added"], &file["removed"]), (&json!(2), &json!(2)));
}

#[laravel::test]
async fn deleting_a_chat_ends_it_and_forgets_it_for_good(app: Application) {
    let chat = start_chat(&app, "hang forever").await;
    session_in_state(chat.id, state::WORKING).await;
    let kept = start_chat(&app, "hello").await;

    app.delete(format!("/chats/{}", chat.id))
        .header("Referer", format!("/sessions/{}", chat.id))
        .await
        .assert_redirect_to("/");

    assert!(!app.resolve::<SessionHub>().await.is_running(chat.id));
    assert!(
        !std::path::Path::new(&chat.cwd).exists(),
        "its scratch folder is left behind"
    );
    assert!(Session::find(chat.id).await.unwrap().is_none());
    assert!(transcript(chat.id).await.is_empty());
    app.get(format!("/sessions/{}", chat.id)).await.assert_not_found();

    let page = app.get(format!("/sessions/{}", kept.id)).await;
    let listed: Vec<i64> = page.assert_inertia().page().props["sidebar"]["chats"]
        .as_array()
        .unwrap()
        .iter()
        .map(|chat| chat["id"].as_i64().unwrap())
        .collect();
    assert_eq!(listed, [kept.id]);
}

#[laravel::test]
async fn deleting_a_chat_from_another_page_stays_on_that_page(app: Application) {
    let chat = start_chat(&app, "hello").await;
    let open = start_chat(&app, "hello again").await;
    session_in_state(chat.id, state::IDLE).await;

    app.delete(format!("/chats/{}", chat.id))
        .header("Referer", format!("/sessions/{}", open.id))
        .await
        .assert_redirect_to(format!("/sessions/{}", open.id));

    assert!(Session::find(chat.id).await.unwrap().is_none());
}

#[laravel::test]
async fn only_a_chat_is_deleted_as_one(app: Application) {
    let chat = start_chat(&app, "hello").await;
    session_in_state(chat.id, state::IDLE).await;
    laravel::model::update!(Session::query().filter(Session::id.eq(chat.id)) { kind: "triage" })
        .await
        .unwrap();

    app.delete(format!("/chats/{}", chat.id)).await.assert_not_found();
    assert!(Session::find(chat.id).await.unwrap().is_some());
}
