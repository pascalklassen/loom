mod support;

use std::path::{Path, PathBuf};

use app::models::session::state;
use app::models::{Project, Session, User};
use laravel::model::create;
use laravel::testing::prelude::*;
use serde_json::Value;
use support::{
    git, kinds, latest_session, push_from_elsewhere, repository, repository_with_remote, session_in_state, transcript,
};

/// Registers the folder as a Project, starts a Chat in it and waits for its turn to end.
async fn idle_chat_in(app: &Application, folder: &Path, prompt: &str) -> Session {
    let project = match Project::first_where(Project::path.eq(folder.display().to_string()))
        .await
        .unwrap()
    {
        Some(project) => project,
        None => create!(Project {
            name: "project",
            path: (folder.display().to_string()),
        })
        .await
        .unwrap(),
    };

    app.post("/chats")
        .json(json!({ "prompt": prompt, "project_id": project.id }))
        .await
        .assert_redirect();

    session_in_state(latest_session().await.id, state::IDLE).await
}

async fn offered(app: &Application, chat: &Session) -> Value {
    let response = app
        .get(format!("/sessions/{}/commits/create", chat.id))
        .header("Accept", "application/json")
        .await;
    response.assert_ok();

    response.json()
}

async fn drafted(app: &Application, chat: &Session, paths: &[&str]) -> String {
    let response = app
        .post(format!("/sessions/{}/commit-messages", chat.id))
        .json(json!({ "paths": paths }))
        .await;
    response.assert_ok();

    response.json()["message"].as_str().unwrap().to_owned()
}

/// Commits through the dialog's route and returns what it flashed: the revision, or the error.
async fn commit(app: &Application, chat: &Session, paths: &[&str], message: &str, push: bool) -> Value {
    let response = app
        .post(format!("/sessions/{}/commits", chat.id))
        .header("Referer", format!("/sessions/{}", chat.id))
        .json(json!({ "paths": paths, "message": message, "push": push }))
        .follow_redirects()
        .await;
    response.assert_ok();

    response.assert_inertia().page().flash["commit"].clone()
}

async fn notices(session_id: i64) -> Vec<String> {
    transcript(session_id)
        .await
        .into_iter()
        .filter(|event| event.kind == "notice")
        .map(|event| event.data["text"].as_str().unwrap_or_default().to_owned())
        .collect()
}

#[laravel::test]
async fn the_commit_dialog_offers_every_uncommitted_file_and_ticks_the_chats_own(app: Application) {
    let (work, _) = repository_with_remote("offered");
    std::fs::write(work.join("mine.txt"), "the user's own\n").unwrap();
    std::fs::write(work.join("README.md"), "# Changed by the user\n").unwrap();

    let chat = idle_chat_in(&app, &work, "write the notes").await;
    let offered = offered(&app, &chat).await;

    assert_eq!(offered["vcs"], "git");
    assert_eq!(offered["branch"], "main");

    let mut files: Vec<(String, String, bool)> = offered["files"]
        .as_array()
        .unwrap()
        .iter()
        .map(|file| {
            (
                file["path"].as_str().unwrap().to_owned(),
                file["status"].as_str().unwrap().to_owned(),
                file["ticked"].as_bool().unwrap(),
            )
        })
        .collect();
    files.sort();

    assert_eq!(
        files,
        [
            ("README.md".to_owned(), "modified".to_owned(), false),
            ("mine.txt".to_owned(), "untracked".to_owned(), false),
            ("notes.txt".to_owned(), "untracked".to_owned(), true),
        ]
    );
}

#[laravel::test]
async fn a_cheap_one_off_call_drafts_the_message_from_the_history_and_the_chat(app: Application) {
    let (work, _) = repository_with_remote("draft");
    let chat = idle_chat_in(&app, &work, "write the notes").await;
    let events_before = transcript(chat.id).await.len();

    let message = drafted(&app, &chat, &["notes.txt"]).await;

    assert!(message.starts_with("Drafted by haiku, kept nowhere"), "{message}");
    assert!(message.contains("Follow the style of the recent commits below."));
    assert!(message.contains("Branch: main"));
    assert!(message.contains("- first\n"));
    assert!(message.contains("User: write the notes"));
    assert!(message.contains("- untracked notes.txt, +3 -0"));
    assert!(message.contains("+second"));
    assert_eq!(
        transcript(chat.id).await.len(),
        events_before,
        "the Chat itself is not asked"
    );
}

#[laravel::test]
async fn this_machines_commit_style_wins_over_the_projects_file(app: Application) {
    let (work, _) = repository_with_remote("style");
    std::fs::create_dir_all(work.join(".loom")).unwrap();
    std::fs::write(
        work.join(".loom/config.yaml"),
        "commit:\n  style: The file's style.\n  model: sonnet\n",
    )
    .unwrap();
    let chat = idle_chat_in(&app, &work, "write the notes").await;

    let message = drafted(&app, &chat, &["notes.txt"]).await;
    assert!(message.starts_with("Drafted by sonnet"), "{message}");
    assert!(message.contains("Follow this commit style:\nThe file's style."));

    app.put(format!("/projects/{}/commit-setup", chat.project_id.unwrap()))
        .json(json!({ "style": "ABC-123: subject from the branch", "model": "", "place": "machine" }))
        .await
        .assert_redirect();

    let message = drafted(&app, &chat, &["notes.txt"]).await;
    assert!(message.starts_with("Drafted by sonnet"), "{message}");
    assert!(message.contains("Follow this commit style:\nABC-123: subject from the branch"));
}

#[laravel::test]
async fn the_project_page_can_write_the_commit_style_into_the_projects_file(app: Application) {
    let work = repository("style-file");
    let project = create!(Project {
        name: "project",
        path: (work.display().to_string()),
    })
    .await
    .unwrap();

    app.put(format!("/projects/{}/commit-setup", project.id))
        .json(json!({ "style": "Conventional Commits.", "model": "opus", "place": "file" }))
        .await
        .assert_redirect();

    app.get(format!("/projects/{}", project.id))
        .await
        .assert_inertia()
        .equals(
            "config.commit",
            json!({ "style": "Conventional Commits.", "model": "opus" }),
        )
        .equals("project.commit.style", Value::Null)
        .equals("project.version_control", "git");
}

#[laravel::test]
async fn committing_records_only_the_ticked_files_pushes_them_and_says_so(app: Application) {
    let (work, remote) = repository_with_remote("commit");
    std::fs::write(work.join("mine.txt"), "the user's own\n").unwrap();
    let chat = idle_chat_in(&app, &work, "write the notes").await;

    let outcome = commit(
        &app,
        &chat,
        &["notes.txt"],
        "Add the notes\n\nThey list three things.",
        true,
    )
    .await;

    let revision = outcome["revision"].as_str().unwrap().to_owned();
    assert_eq!(outcome["error"], Value::Null);
    assert_eq!(
        git(&remote, &["log", "-1", "--format=%B", "main"]),
        "Add the notes\n\nThey list three things."
    );
    assert_eq!(git(&remote, &["show", "--name-only", "--format=", "main"]), "notes.txt");
    assert_eq!(git(&work, &["status", "--porcelain"]), "?? mine.txt");
    assert_eq!(
        notices(chat.id).await.last().unwrap(),
        &format!("Committed {revision} “Add the notes” and pushed it to origin/main.")
    );

    let offered = offered(&app, &chat).await;
    assert_eq!(offered["files"].as_array().unwrap().len(), 1, "only mine.txt is left");
}

#[laravel::test]
async fn a_branch_without_an_upstream_is_pushed_to_origin_and_tracks_it(app: Application) {
    let (work, remote) = repository_with_remote("upstream");
    git(&work, &["switch", "-q", "-c", "feature/notes"]);
    let chat = idle_chat_in(&app, &work, "write the notes").await;

    commit(&app, &chat, &["notes.txt"], "Add the notes", true).await;

    assert_eq!(
        git(&remote, &["log", "-1", "--format=%s", "feature/notes"]),
        "Add the notes"
    );
    assert_eq!(
        git(&work, &["rev-parse", "--abbrev-ref", "feature/notes@{u}"]),
        "origin/feature/notes"
    );
}

#[laravel::test]
async fn a_commit_without_the_push_stays_local(app: Application) {
    let (work, remote) = repository_with_remote("local");
    let chat = idle_chat_in(&app, &work, "write the notes").await;

    let outcome = commit(&app, &chat, &["notes.txt"], "Add the notes", false).await;

    assert_eq!(git(&work, &["log", "-1", "--format=%s"]), "Add the notes");
    assert_eq!(git(&remote, &["log", "-1", "--format=%s", "main"]), "first");
    assert!(
        notices(chat.id)
            .await
            .last()
            .unwrap()
            .ends_with("“Add the notes” without pushing it.")
    );
    assert_eq!(outcome["error"], Value::Null);
    assert_eq!(
        git(&work, &["log", "-1", "--format=%an <%ae>"]),
        "Loom Tests <loom@example.test>",
        "the desktop's Commits are authored by the machine's own git identity, as before"
    );
}

fn served() -> Application {
    app::testing::create_with([("LOOM_SERVED", "true".to_owned())])
}

#[laravel::test(app = served)]
async fn a_served_chats_commit_carries_its_users_name_and_email(app: Application) {
    let ada = create!(User::factory() { name: "Ada", email: "ada@example.com" })
        .await
        .unwrap();
    let work = repository("served-commit");
    let project = create!(Project {
        name: "project",
        path: (work.display().to_string()),
    })
    .await
    .unwrap();
    let chat = create!(Session {
        user_id: ada.id,
        project_id: project.id,
        kind: "chat",
        title: "Notes",
        cwd: (work.display().to_string()),
        claude_session_id: (laravel::str::uuid().to_string()),
        mcp_token: (laravel::str::random(16)),
        state: state::IDLE,
        permission_mode: "default",
    })
    .await
    .unwrap();
    std::fs::write(
        work.join("notes.txt"),
        "notes
",
    )
    .unwrap();

    let response = app
        .post(format!("/sessions/{}/commits", chat.id))
        .acting_as(&ada)
        .header("Referer", format!("/sessions/{}", chat.id))
        .json(json!({ "paths": ["notes.txt"], "message": "Add the notes", "push": false }))
        .follow_redirects()
        .await;

    assert_eq!(response.assert_inertia().page().flash["commit"]["error"], Value::Null);
    assert_eq!(
        git(&work, &["log", "-1", "--format=%an <%ae>, %cn <%ce>: %s"]),
        "Ada <ada@example.com>, Ada <ada@example.com>: Add the notes"
    );
}

#[laravel::test]
async fn a_push_the_remote_refused_waits_for_a_pull_which_rebases_and_pushes_again(app: Application) {
    let (work, remote) = repository_with_remote("behind");
    push_from_elsewhere(&remote, "elsewhere.txt", "theirs\n");
    let chat = idle_chat_in(&app, &work, "write the notes").await;

    let outcome = commit(&app, &chat, &["notes.txt"], "Add the notes", true).await;

    assert!(outcome["error"].as_str().unwrap().contains("rejected"));
    let chat = Session::find_or_fail(chat.id).await.unwrap();
    assert!(chat.unpublished.is_some());
    assert!(chat.unpublished_behind);
    app.get(format!("/sessions/{}", chat.id))
        .await
        .assert_inertia()
        .equals("commit.behind", true);

    app.post(format!("/sessions/{}/pulls", chat.id)).await.assert_redirect();

    assert_eq!(
        git(&remote, &["log", "--format=%s", "main"]),
        "Add the notes\nElsewhere\nfirst"
    );
    let chat = Session::find_or_fail(chat.id).await.unwrap();
    assert_eq!(chat.unpublished, None);
    assert_eq!(
        notices(chat.id).await.last().unwrap(),
        "Pulled, and pushed to origin/main."
    );
}

#[laravel::test]
async fn conflicts_from_a_pull_are_handed_to_the_chat(app: Application) {
    let (work, remote) = repository_with_remote("conflict");
    push_from_elsewhere(&remote, "notes.txt", "theirs\n");
    let chat = idle_chat_in(&app, &work, "write the notes").await;
    commit(&app, &chat, &["notes.txt"], "Add the notes", true).await;

    app.post(format!("/sessions/{}/pulls", chat.id)).await.assert_redirect();

    let asked = support::eventually("the Chat to be asked to resolve the conflicts", async || {
        transcript(chat.id)
            .await
            .into_iter()
            .filter(|event| event.kind == "user")
            .filter_map(|event| event.data["text"].as_str().map(str::to_owned))
            .find(|text| text.contains("conflicts in: notes.txt"))
    })
    .await;
    assert!(asked.contains("git rebase --continue"));
    assert!(
        notices(chat.id)
            .await
            .iter()
            .any(|notice| notice == "Pulling left conflicts in notes.txt. Claude Code is resolving them.")
    );
}

#[laravel::test]
async fn retry_push_publishes_a_commit_that_stayed_local(app: Application) {
    let (work, remote) = repository_with_remote("retry");
    let chat = idle_chat_in(&app, &work, "write the notes").await;
    git(&work, &["remote", "set-url", "origin", "D:/nowhere/loom-missing.git"]);

    let outcome = commit(&app, &chat, &["notes.txt"], "Add the notes", true).await;
    assert!(outcome["error"].is_string());
    let chat = Session::find_or_fail(chat.id).await.unwrap();
    assert!(chat.unpublished.is_some());
    assert!(!chat.unpublished_behind);

    git(&work, &["remote", "set-url", "origin", &remote.display().to_string()]);
    app.post(format!("/sessions/{}/pushes", chat.id))
        .await
        .assert_redirect();

    assert_eq!(git(&remote, &["log", "-1", "--format=%s", "main"]), "Add the notes");
    assert_eq!(Session::find_or_fail(chat.id).await.unwrap().unpublished, None);
}

#[laravel::test]
async fn a_commit_is_refused_while_the_project_is_mid_rebase_or_detached(app: Application) {
    let (work, _) = repository_with_remote("detached");
    let chat = idle_chat_in(&app, &work, "write the notes").await;
    git(&work, &["switch", "-q", "--detach"]);

    app.get(format!("/sessions/{}", chat.id)).await.assert_inertia().equals(
        "commit.refused",
        "The Project is on a detached HEAD, so there is no branch to commit to.",
    );
    let outcome = commit(&app, &chat, &["notes.txt"], "Add the notes", true).await;

    assert_eq!(outcome["revision"], Value::Null);
    assert_eq!(
        outcome["error"],
        "The Project is on a detached HEAD, so there is no branch to commit to."
    );
}

#[laravel::test]
async fn a_chat_in_no_project_has_nothing_to_commit_to(app: Application) {
    app.post("/chats")
        .json(json!({ "prompt": "hello" }))
        .await
        .assert_redirect();
    let chat = session_in_state(latest_session().await.id, state::IDLE).await;

    app.get(format!("/sessions/{}", chat.id))
        .await
        .assert_inertia()
        .equals("commit", Value::Null);
    app.get(format!("/sessions/{}/commits/create", chat.id))
        .header("Accept", "application/json")
        .await
        .assert_status(409);
}

/// An SVN working copy, as far as Loom and the stand-in `svn` can tell, with a changed file.
fn svn_working_copy(name: &str) -> PathBuf {
    let folder = support::plain_folder(name);
    std::fs::write(folder.join(".svn/fake-status"), "M       src\\main.c\n").unwrap();

    folder
}

fn svn_log(folder: &Path) -> Vec<Value> {
    std::fs::read_to_string(folder.join(".svn/fake-log"))
        .unwrap_or_default()
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect()
}

#[laravel::test]
async fn in_svn_a_commit_adds_the_new_files_and_commits_exactly_the_ticked_ones(app: Application) {
    let folder = svn_working_copy("svn-commit");
    let chat = idle_chat_in(&app, &folder, "write the notes").await;
    std::fs::write(
        folder.join(".svn/fake-status"),
        "M       src\\main.c\n?       notes.txt\n",
    )
    .unwrap();

    let offered = offered(&app, &chat).await;
    assert_eq!(offered["vcs"], "svn");
    assert_eq!(offered["branch"], "^/trunk");
    assert_eq!(
        offered["files"],
        json!([
            { "path": "src/main.c", "from": null, "status": "modified", "ticked": false },
            { "path": "notes.txt", "from": null, "status": "untracked", "ticked": true },
        ])
    );

    let message = drafted(&app, &chat, &["notes.txt"]).await;
    assert!(message.contains("- ABC-6: earlier work"), "{message}");

    let outcome = commit(&app, &chat, &["notes.txt"], "ABC-7: add the notes", false).await;

    assert_eq!(outcome["revision"], "r7");
    let log = svn_log(&folder);
    let add = log.iter().find(|entry| entry["command"] == "add").unwrap();
    assert_eq!(add["targets"], json!(["notes.txt"]));
    let committed = log.iter().find(|entry| entry["command"] == "commit").unwrap();
    assert_eq!(committed["targets"], json!(["notes.txt"]));
    assert_eq!(committed["message"], "ABC-7: add the notes");
    assert_eq!(
        notices(chat.id).await.last().unwrap(),
        "Committed r7 “ABC-7: add the notes” to SVN."
    );
}

#[laravel::test]
async fn in_svn_an_out_of_date_commit_waits_for_a_pull_and_then_a_new_commit(app: Application) {
    let folder = svn_working_copy("svn-behind");
    let chat = idle_chat_in(&app, &folder, "hello").await;
    std::fs::write(folder.join(".svn/fake-out-of-date"), "").unwrap();

    let outcome = commit(&app, &chat, &["src/main.c"], "ABC-7: fix main", false).await;

    assert_eq!(outcome["revision"], Value::Null);
    assert!(outcome["error"].as_str().unwrap().contains("out of date"));
    assert!(Session::find_or_fail(chat.id).await.unwrap().unpublished_behind);

    app.post(format!("/sessions/{}/pulls", chat.id)).await.assert_redirect();

    assert!(svn_log(&folder).iter().any(|entry| entry["command"] == "update"));
    assert_eq!(Session::find_or_fail(chat.id).await.unwrap().unpublished, None);
    assert_eq!(
        notices(chat.id).await.last().unwrap(),
        "Pulled the latest revision. Commit again to publish the Chat's work."
    );

    let outcome = commit(&app, &chat, &["src/main.c"], "ABC-7: fix main", false).await;
    assert_eq!(outcome["revision"], "r7");
}

#[laravel::test]
async fn in_svn_a_working_copy_with_conflicts_refuses_a_commit(app: Application) {
    let folder = svn_working_copy("svn-conflict");
    let chat = idle_chat_in(&app, &folder, "hello").await;
    std::fs::write(folder.join(".svn/fake-status"), "C       src\\main.c\n").unwrap();

    app.get(format!("/sessions/{}", chat.id)).await.assert_inertia().equals(
        "commit.refused",
        "The working copy has conflicts in src/main.c. Resolve them first.",
    );
    assert_eq!(kinds(chat.id).await.last().unwrap(), "result");
}

#[laravel::test]
async fn the_folder_browser_marks_the_roots_of_git_and_svn(app: Application) {
    let parent = std::env::temp_dir().join(format!("loom-test-badges-{}", laravel::str::random(8)));
    for (folder, marker) in [("repo", ".git"), ("working-copy", ".svn"), ("plain", "src")] {
        std::fs::create_dir_all(parent.join(folder).join(marker)).unwrap();
    }

    app.get(format!("/folders?path={}", parent.display()))
        .header("Accept", "application/json")
        .await
        .assert_json(json!({
            "folders": ["plain", "repo", "working-copy"],
            "version_control": null,
            "roots": { "repo": "git", "working-copy": "svn" },
        }));

    app.get(format!("/folders?path={}", parent.join("repo").join(".git").display()))
        .header("Accept", "application/json")
        .await
        .assert_json(json!({ "version_control": "git" }));
}

#[laravel::test]
async fn a_commit_that_fails_outright_offers_no_retry_and_a_local_one_keeps_an_unpushed_one(app: Application) {
    let (work, _) = repository_with_remote("failures");
    let chat = idle_chat_in(&app, &work, "write the notes").await;
    std::fs::write(
        work.join(".git/hooks/pre-commit"),
        "#!/bin/sh\necho refused by the hook >&2\nexit 1\n",
    )
    .unwrap();

    let outcome = commit(&app, &chat, &["notes.txt"], "#12: add the notes", true).await;

    assert!(outcome["error"].as_str().unwrap().contains("refused by the hook"));
    assert_eq!(Session::find_or_fail(chat.id).await.unwrap().unpublished, None);

    std::fs::remove_file(work.join(".git/hooks/pre-commit")).unwrap();
    git(&work, &["remote", "set-url", "origin", "D:/nowhere/loom-missing.git"]);
    commit(&app, &chat, &["notes.txt"], "#12: add the notes", true).await;
    assert_eq!(git(&work, &["log", "-1", "--format=%s"]), "#12: add the notes");

    std::fs::write(work.join("more.txt"), "more\n").unwrap();
    commit(&app, &chat, &["more.txt"], "Add more", false).await;

    assert!(Session::find_or_fail(chat.id).await.unwrap().unpublished.is_some());
}

#[laravel::test]
async fn a_pull_is_refused_unless_the_remote_moved_ahead(app: Application) {
    let (work, _) = repository_with_remote("no-pull");
    let chat = idle_chat_in(&app, &work, "hello").await;

    app.post(format!("/sessions/{}/pulls", chat.id)).await.assert_redirect();

    assert_eq!(git(&work, &["log", "--format=%s"]), "first");
    assert!(notices(chat.id).await.is_empty());
}

#[laravel::test]
async fn in_svn_each_ticked_path_is_committed_alone(app: Application) {
    let folder = svn_working_copy("svn-depth");
    let chat = idle_chat_in(&app, &folder, "hello").await;
    std::fs::write(folder.join(".svn/fake-status"), " M      src\nM       src\\main.c\n").unwrap();

    commit(&app, &chat, &["src"], "Set a property on src", false).await;

    let committed = svn_log(&folder)
        .into_iter()
        .find(|entry| entry["command"] == "commit")
        .unwrap();
    assert_eq!(committed["targets"], json!(["src"]));
    assert_eq!(committed["args"][0], "--depth");
    assert_eq!(committed["args"][1], "empty");
}

#[laravel::test]
async fn in_svn_a_file_moved_without_svn_knowing_is_committed_as_a_move(app: Application) {
    let folder = svn_working_copy("svn-move");
    let chat = idle_chat_in(&app, &folder, "hello").await;
    std::fs::remove_file(folder.join("src/main.c")).unwrap();
    std::fs::create_dir_all(folder.join("lib")).unwrap();
    std::fs::write(folder.join("lib/main.c"), "moved and edited\n").unwrap();
    std::fs::write(
        folder.join(".svn/fake-status"),
        "!       src/main.c\n?       lib/main.c\n",
    )
    .unwrap();

    let offered = offered(&app, &chat).await;
    assert_eq!(
        offered["files"],
        json!([{ "path": "lib/main.c", "from": "src/main.c", "status": "renamed", "ticked": false }])
    );

    let outcome = commit(&app, &chat, &["lib/main.c"], "Move main into lib", false).await;

    assert_eq!(outcome["revision"], "r7");
    let commands: Vec<String> = svn_log(&folder)
        .iter()
        .map(|entry| entry["command"].as_str().unwrap().to_owned())
        .filter(|command| ["revert", "move", "commit"].contains(&command.as_str()))
        .collect();
    assert_eq!(commands, ["revert", "move", "commit"]);
    let committed = svn_log(&folder)
        .into_iter()
        .find(|entry| entry["command"] == "commit")
        .unwrap();
    assert_eq!(committed["targets"], json!(["lib/main.c", "src/main.c"]));
    assert_eq!(
        std::fs::read_to_string(folder.join("lib/main.c")).unwrap(),
        "moved and edited\n"
    );
    assert!(!folder.join("src/main.c").exists());
}

#[laravel::test]
async fn a_branch_that_tracks_a_local_branch_is_pushed_to_origin_and_keeps_tracking_it(app: Application) {
    let (work, remote) = repository_with_remote("local-upstream");
    git(&work, &["switch", "-q", "-c", "topic", "--track", "main"]);
    let chat = idle_chat_in(&app, &work, "write the notes").await;

    let outcome = commit(&app, &chat, &["notes.txt"], "Add the notes", true).await;

    assert_eq!(outcome["error"], Value::Null);
    assert_eq!(git(&remote, &["log", "-1", "--format=%s", "topic"]), "Add the notes");
    assert_eq!(git(&work, &["config", "branch.topic.remote"]), ".");
}

#[laravel::test]
async fn edits_stashed_for_a_pull_that_conflict_coming_back_go_to_the_chat(app: Application) {
    let (work, remote) = repository_with_remote("stash");
    std::fs::write(work.join("mine.txt"), "base\n").unwrap();
    git(&work, &["add", "mine.txt"]);
    git(&work, &["commit", "-q", "-m", "Add mine"]);
    git(&work, &["push", "-q"]);
    push_from_elsewhere(&remote, "mine.txt", "theirs\n");
    std::fs::write(work.join("mine.txt"), "ours\n").unwrap();
    let chat = idle_chat_in(&app, &work, "write the notes").await;
    commit(&app, &chat, &["notes.txt"], "Add the notes", true).await;

    app.post(format!("/sessions/{}/pulls", chat.id)).await.assert_redirect();

    assert_eq!(git(&remote, &["log", "-1", "--format=%s", "main"]), "Add the notes");
    let asked = support::eventually("the Chat to be asked about the stashed edits", async || {
        transcript(chat.id)
            .await
            .into_iter()
            .filter(|event| event.kind == "user")
            .filter_map(|event| event.data["text"].as_str().map(str::to_owned))
            .find(|text| text.contains("git stash drop"))
    })
    .await;
    assert!(asked.contains("in: mine.txt"));
}

#[laravel::test]
async fn conflicts_from_a_pull_in_an_ended_chat_go_to_a_new_chat(app: Application) {
    let (work, remote) = repository_with_remote("ended");
    push_from_elsewhere(&remote, "notes.txt", "theirs\n");
    let chat = idle_chat_in(&app, &work, "write the notes").await;
    commit(&app, &chat, &["notes.txt"], "Add the notes", true).await;
    app.delete(format!("/sessions/{}", chat.id)).await.assert_redirect();

    app.post(format!("/sessions/{}/pulls", chat.id)).await.assert_redirect();

    let resolver = latest_session().await;
    assert_ne!(resolver.id, chat.id);
    assert_eq!(resolver.title, "Resolve the conflicts in notes.txt");
    assert_eq!(resolver.project_id, chat.project_id);
    assert!(resolver.unpublished.is_some());
    assert_eq!(Session::find_or_fail(chat.id).await.unwrap().unpublished, None);
    assert!(
        notices(chat.id)
            .await
            .last()
            .unwrap()
            .contains(&format!("so Loom started Chat {} to resolve them", resolver.id))
    );
    assert!(
        transcript(resolver.id)
            .await
            .iter()
            .any(|event| event.kind == "user" && event.data["text"].as_str().unwrap().contains("rebase --continue"))
    );
}
