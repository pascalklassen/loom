mod support;

use std::path::{Path, PathBuf};

use app::models::effort::stage;
use app::models::session::{kind, state};
use app::models::{Effort, GateRun, Project, Session, User};
use laravel::model::create;
use laravel::testing::prelude::*;
use serde_json::Value;
use support::{call_tool, eventually, git, repository, repository_with_remote, session_in_state, transcript};

const NO_TOKEN: &str = "Set a GitHub token in your settings for Loom to reach GitHub as you.";

fn served() -> Application {
    app::testing::create_with([("LOOM_SERVED", "true".to_owned())])
}

async fn ada() -> User {
    support::with_profile(
        create!(User::factory() { name: "Ada", email: "ada@example.com" })
            .await
            .unwrap(),
    )
    .await
}

/// Saves the User's GitHub token through their settings; fake-gh takes `ghp_<login>` as valid.
async fn set_token(app: &Application, user: &User, token: &str) {
    app.put("/settings/github-token")
        .acting_as(user)
        .form([("github_token", token)])
        .await
        .assert_valid(&["github_token"]);
}

/// Has the repository note, for each push, the `GH_TOKEN` git ran with and the config Loom gave
/// it on the command line, such as a credential helper.
fn noting_pushes(repository: &Path) {
    let hook = repository.join(".git/hooks/pre-push");
    std::fs::write(
        &hook,
        "#!/bin/sh\necho \"token=${GH_TOKEN:-none} config=${GIT_CONFIG_PARAMETERS:-none}\" >> \"$(git rev-parse --git-common-dir)/pushes.log\"\n",
    )
    .unwrap();

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755)).unwrap();
    }
}

fn pushes(repository: &Path) -> Vec<String> {
    std::fs::read_to_string(repository.join(".git/pushes.log"))
        .unwrap_or_default()
        .lines()
        .map(str::to_owned)
        .collect()
}

/// A repository on (fake) GitHub, whose Efforts merge through pull requests and keep their Spec
/// and Tickets as files. Pushes land in a bare repository beside it, and fetches fail, as no
/// network is reached.
fn on_github(name: &str) -> PathBuf {
    let checkout = repository(name);
    let origin = checkout.with_extension("origin.git");
    git(
        &checkout,
        &["init", "-q", "--bare", "-b", "main", &origin.display().to_string()],
    );
    let github = "git@github.com:acme/widgets.git";
    git(&checkout, &["remote", "add", "origin", github]);
    git(
        &checkout,
        &["config", &format!("url.{}.pushInsteadOf", origin.display()), github],
    );
    git(&checkout, &["config", "core.sshCommand", "false"]);
    git(&checkout, &["push", "-q", "origin", "main"]);
    std::fs::write(
        checkout.join(".git/fake-github.json"),
        json!({ "issues": [], "labels": [], "pulls": [] }).to_string(),
    )
    .unwrap();

    let loom = checkout.join(".loom");
    std::fs::create_dir_all(loom.join("gates")).unwrap();
    std::fs::write(
        loom.join("config.yaml"),
        "base_branch: main\ntracker: local\nmerge_via: pull_request\n",
    )
    .unwrap();
    std::fs::write(loom.join("gates/final.yaml"), "when: merge\nrun: git --version\n").unwrap();
    noting_pushes(&checkout);

    checkout
}

fn github_log(checkout: &Path) -> Vec<Value> {
    let github: Value =
        serde_json::from_str(&std::fs::read_to_string(checkout.join(".git/fake-github.json")).unwrap()).unwrap();

    github["log"].as_array().cloned().unwrap_or_default()
}

/// Each logged `gh` command, as its first two words and the token it ran with.
fn ran_with(checkout: &Path) -> Vec<(String, Value)> {
    github_log(checkout)
        .iter()
        .map(|logged| {
            let args = logged["args"].as_array().unwrap();
            let command = format!("{} {}", args[0].as_str().unwrap(), args[1].as_str().unwrap());

            (command, logged["token"].clone())
        })
        .collect()
}

async fn register_as(app: &Application, user: &User, path: &Path) -> Project {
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

async fn advance(app: &Application, user: &User, effort: &Effort, to: &str) {
    app.post(format!("/efforts/{}/advance", effort.id))
        .acting_as(user)
        .json(json!({ "stage": to }))
        .await
        .assert_redirect();

    assert_eq!(Effort::find_or_fail(effort.id).await.unwrap().stage, to);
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

/// Takes a Quick Effort of the User's through Grill, Implement, Review and its Gates into its
/// Merge Stage, none of which publishes. Returns the Effort and the Session writing its pull request.
async fn at_its_merge(app: &Application, user: &User, checkout: &Path) -> (Effort, Session) {
    let project = register_as(app, user, checkout).await;
    app.post(format!("/projects/{}/efforts", project.id))
        .acting_as(user)
        .json(json!({ "title": "Add a greeting", "idea": "Say hello to the user." }))
        .await
        .assert_redirect();
    let effort = Effort::query()
        .order_by(Effort::id.desc())
        .first()
        .await
        .unwrap()
        .expect("an Effort");

    let grill = session_of(effort.id, kind::GRILL).await;
    session_in_state(grill.id, state::IDLE).await;
    advance(app, user, &effort, stage::IMPLEMENT).await;
    session_in_state(grill.id, state::IDLE).await;
    let worktree = Path::new(&effort.worktree_path);
    std::fs::write(worktree.join("greeting.txt"), "Hello!\n").unwrap();
    git(worktree, &["add", "-A"]);
    git(worktree, &["commit", "-q", "-m", "add greeting.txt"]);
    let finished = call_tool(app, &grill, "finish_work", json!({ "summary": "Greets the user." })).await;
    assert_eq!(finished["isError"], false, "{finished}");

    advance(app, user, &effort, stage::REVIEW).await;
    let reviewer = session_of(effort.id, kind::REVIEW).await;
    session_in_state(reviewer.id, state::IDLE).await;
    call_tool(
        app,
        &reviewer,
        "submit_review",
        json!({ "summary": "Fine.", "findings": [] }),
    )
    .await;

    advance(app, user, &effort, stage::GATES).await;
    eventually("the Merge Gate to pass", async || {
        GateRun::first_where(GateRun::trigger.eq("merge") & GateRun::status.eq("passed"))
            .await
            .unwrap()
    })
    .await;
    let gated = settled(effort.id).await;
    assert_eq!(gated.error, None);

    advance(app, user, &effort, stage::MERGE).await;
    let writer = session_of(effort.id, kind::PR).await;
    session_in_state(writer.id, state::IDLE).await;

    (Effort::find_or_fail(effort.id).await.unwrap(), writer)
}

async fn write_the_pull_request(app: &Application, writer: &Session) {
    let taken = call_tool(
        app,
        writer,
        "submit_pr_body",
        json!({ "title": "Greet the user", "body": "Says hello." }),
    )
    .await;
    assert_eq!(taken["isError"], false, "{taken}");
}

#[laravel::test(app = served)]
async fn a_served_user_works_without_a_token_until_the_pull_request_and_opens_it_once_they_set_one(app: Application) {
    let ada = ada().await;
    let checkout = on_github("no-token");
    let (effort, writer) = at_its_merge(&app, &ada, &checkout).await;

    write_the_pull_request(&app, &writer).await;
    let stopped = settled(effort.id).await;

    let error = stopped.error.unwrap_or_default();
    assert!(error.contains(NO_TOKEN), "{error}");
    assert_eq!(stopped.pr_number, None);
    assert!(pushes(&checkout).is_empty(), "nothing was pushed");
    assert!(github_log(&checkout).is_empty(), "nothing reached GitHub");

    set_token(&app, &ada, "ghp_ada").await;
    write_the_pull_request(&app, &writer).await;
    let opened = settled(effort.id).await;

    assert_eq!(opened.error, None);
    assert!(opened.pr_number.is_some());
    assert_eq!(ran_with(&checkout), [("pr create".to_owned(), json!("ghp_ada"))]);
}

#[laravel::test(app = served)]
async fn a_served_users_effort_pushes_opens_and_merges_its_pull_request_with_their_token(app: Application) {
    let ada = ada().await;
    set_token(&app, &ada, "ghp_ada").await;
    let checkout = on_github("with-token");
    let (effort, writer) = at_its_merge(&app, &ada, &checkout).await;

    write_the_pull_request(&app, &writer).await;
    assert_eq!(settled(effort.id).await.error, None);
    app.post(format!("/efforts/{}/merge", effort.id))
        .acting_as(&ada)
        .await
        .assert_redirect();
    let merged = settled(effort.id).await;

    assert_eq!(merged.error, None);
    assert_eq!(merged.stage, stage::DONE);
    assert_eq!(
        git(&checkout.with_extension("origin.git"), &["show", "main:greeting.txt"]),
        "Hello!"
    );
    assert_eq!(
        ran_with(&checkout),
        [
            ("pr create".to_owned(), json!("ghp_ada")),
            ("pr merge".to_owned(), json!("ghp_ada")),
        ]
    );

    // Loom's own pushes offer GitHub the token alone, through `gh` as git's credential helper.
    let pushed = pushes(&checkout);
    assert!(!pushed.is_empty());
    for push in pushed.iter().filter(|push| push.contains("config='")) {
        assert!(push.starts_with("token=ghp_ada "), "{push}");
        assert!(push.contains("'credential.https://github.com.helper'=''"), "{push}");
        assert!(push.contains("auth git-credential"), "{push}");
    }
    assert_eq!(
        pushed.iter().filter(|push| push.contains("config='")).count(),
        3,
        "the pushes that opened the pull request, came before its merge and deleted its branch: {pushed:?}"
    );
}

#[laravel::test]
async fn the_desktops_implicit_user_publishes_with_the_machines_own_logins(app: Application) {
    let implicit = User::find_implicit().await.unwrap();
    let checkout = on_github("desktop");
    let (effort, writer) = at_its_merge(&app, &implicit, &checkout).await;

    write_the_pull_request(&app, &writer).await;
    assert_eq!(settled(effort.id).await.error, None);
    app.post(format!("/efforts/{}/merge", effort.id))
        .await
        .assert_redirect();
    let merged = settled(effort.id).await;

    assert_eq!(merged.error, None);
    assert_eq!(merged.stage, stage::DONE);
    assert_eq!(
        ran_with(&checkout),
        [
            ("pr create".to_owned(), Value::Null),
            ("pr merge".to_owned(), Value::Null),
        ]
    );
    let pushed = pushes(&checkout);
    assert!(!pushed.is_empty());
    for push in pushed {
        assert_eq!(push, "token=none config=none");
    }
}

#[laravel::test(app = served)]
async fn ending_an_effort_closes_its_pull_request_with_its_users_token(app: Application) {
    let ada = ada().await;
    set_token(&app, &ada, "ghp_ada").await;
    let checkout = on_github("end");
    let (effort, writer) = at_its_merge(&app, &ada, &checkout).await;
    write_the_pull_request(&app, &writer).await;
    assert_eq!(settled(effort.id).await.error, None);

    app.delete(format!("/efforts/{}", effort.id))
        .acting_as(&ada)
        .await
        .assert_redirect();
    settled(effort.id).await;

    assert_eq!(
        ran_with(&checkout),
        [
            ("pr create".to_owned(), json!("ghp_ada")),
            ("pr close".to_owned(), json!("ghp_ada")),
        ]
    );
}

/// A Chat of the User's in the repository, once its turn has ended.
async fn idle_chat(app: &Application, user: &User, folder: &Path, prompt: &str) -> Session {
    let project = register_as(app, user, folder).await;
    app.post("/chats")
        .acting_as(user)
        .json(json!({ "prompt": prompt, "project_id": project.id }))
        .await
        .assert_redirect();

    let chat = Session::query()
        .order_by(Session::id.desc())
        .first()
        .await
        .unwrap()
        .expect("a Chat");

    session_in_state(chat.id, state::IDLE).await
}

async fn commit(app: &Application, user: &User, chat: &Session) -> Value {
    let response = app
        .post(format!("/sessions/{}/commits", chat.id))
        .acting_as(user)
        .header("Referer", format!("/sessions/{}", chat.id))
        .json(json!({ "paths": ["notes.txt"], "message": "Add the notes", "push": true }))
        .follow_redirects()
        .await;
    response.assert_ok();

    response.assert_inertia().page().flash["commit"].clone()
}

#[laravel::test(app = served)]
async fn a_served_chats_commit_waits_for_a_token_to_push_and_pushes_with_it(app: Application) {
    let ada = ada().await;
    let (work, remote) = repository_with_remote("chat-push");
    noting_pushes(&work);
    let chat = idle_chat(&app, &ada, &work, "write the notes").await;

    let outcome = commit(&app, &ada, &chat).await;

    assert!(outcome["revision"].is_string(), "the commit is kept: {outcome}");
    assert!(outcome["error"].as_str().unwrap().contains(NO_TOKEN), "{outcome}");
    assert_eq!(git(&remote, &["log", "-1", "--format=%s", "main"]), "first");
    let unpublished = Session::find_or_fail(chat.id).await.unwrap().unpublished;
    assert!(unpublished.unwrap_or_default().contains(NO_TOKEN));

    set_token(&app, &ada, "ghp_ada").await;
    app.post(format!("/sessions/{}/pushes", chat.id))
        .acting_as(&ada)
        .await
        .assert_redirect();

    assert_eq!(git(&remote, &["log", "-1", "--format=%s", "main"]), "Add the notes");
    assert_eq!(Session::find_or_fail(chat.id).await.unwrap().unpublished, None);
    let pushed = pushes(&work);
    assert_eq!(pushed.len(), 1, "{pushed:?}");
    assert!(pushed[0].starts_with("token=ghp_ada "), "{pushed:?}");
    assert!(pushed[0].contains("auth git-credential"), "{pushed:?}");
}

#[laravel::test]
async fn a_desktop_chats_commit_pushes_with_the_machines_own_logins(app: Application) {
    let implicit = User::find_implicit().await.unwrap();
    let (work, remote) = repository_with_remote("desktop-chat-push");
    noting_pushes(&work);
    let chat = idle_chat(&app, &implicit, &work, "write the notes").await;

    let outcome = commit(&app, &implicit, &chat).await;

    assert_eq!(outcome["error"], Value::Null);
    assert_eq!(git(&remote, &["log", "-1", "--format=%s", "main"]), "Add the notes");
    assert_eq!(pushes(&work), ["token=none config=none"]);
}

#[laravel::test(app = served)]
async fn claude_code_never_gets_the_users_token(app: Application) {
    let ada = ada().await;
    set_token(&app, &ada, "ghp_ada").await;
    let chat = idle_chat(&app, &ada, &repository("token-free"), "which token").await;

    let answer = transcript(chat.id)
        .await
        .into_iter()
        .find(|event| event.kind == "assistant_text")
        .expect("an answer");

    assert_eq!(answer.data["text"], "token none");
}
