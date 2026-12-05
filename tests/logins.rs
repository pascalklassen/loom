mod support;

use std::path::PathBuf;

use app::models::Account;
use app::models::session::state;
use app::sessions::Logins;
use app::sessions::logins::{Login, state as login};
use laravel::model::create;
use laravel::testing::prelude::*;
use support::{eventually, latest_session, session_in_state, transcript};

/// An Account whose config dir the fake Claude Code reads as logged in or out.
async fn account(name: &str, logged_in: bool) -> (Account, PathBuf) {
    let dir = std::env::temp_dir().join(format!("loom-test-{name}-{}", laravel::str::random(8)));
    std::fs::create_dir_all(&dir).unwrap();

    if !logged_in {
        std::fs::write(dir.join("fake-logged-out"), "").unwrap();
    }

    let account = create!(Account {
        name: name,
        config_dir: (dir.display().to_string()),
        current: true,
    })
    .await
    .unwrap();

    (account, dir)
}

async fn login_becomes(app: &Application, account_id: i64, wanted: &str) -> Login {
    let logins = app.resolve::<Logins>().await;

    eventually(&format!("the login to be {wanted}"), async || {
        Some(logins.login(Some(account_id))).filter(|login| login.state == wanted)
    })
    .await
}

#[laravel::test]
async fn each_accounts_login_shows_once_claude_code_has_said(app: Application) {
    let (account, _) = account("work", false).await;

    app.get("/accounts").await.assert_ok();
    login_becomes(&app, account.id, login::LOGGED_OUT).await;

    app.get("/accounts")
        .await
        .assert_inertia()
        .equals("accounts.0.login.state", "logged_out")
        .equals("login.state", "logged_out")
        .equals("accounts.0.login.email", serde_json::Value::Null);
}

#[laravel::test]
async fn a_logged_in_account_names_who_it_is_logged_in_as(app: Application) {
    let (account, _) = account("work", true).await;

    app.get("/").await.assert_ok();
    let shown = login_becomes(&app, account.id, login::LOGGED_IN).await;

    assert_eq!(shown.email.as_deref(), Some("fake@example.test"));
    assert_eq!(shown.plan.as_deref(), Some("max"));
}

#[laravel::test]
async fn the_user_logs_in_from_loom_with_the_code_the_login_page_shows(app: Application) {
    let (account, dir) = account("work", false).await;

    app.post(format!("/accounts/{}/login", account.id))
        .await
        .assert_redirect();

    let logging_in = eventually("the login page", async || {
        let shown = app.resolve::<Logins>().await.login(Some(account.id));
        shown.url.is_some().then_some(shown)
    })
    .await;
    assert_eq!(logging_in.state, login::LOGGING_IN);
    assert_eq!(
        logging_in.url.as_deref(),
        Some("https://claude.test/oauth/authorize?state=fake")
    );

    app.put(format!("/accounts/{}/login", account.id))
        .json(json!({ "code": "good-code" }))
        .await
        .assert_redirect();

    let shown = login_becomes(&app, account.id, login::LOGGED_IN).await;
    assert_eq!(shown.email.as_deref(), Some("fake@example.test"));
    assert!(!dir.join("fake-logged-out").exists());
}

#[laravel::test]
async fn a_failed_login_says_why(app: Application) {
    let (account, _) = account("work", false).await;

    app.post(format!("/accounts/{}/login", account.id)).await;
    login_becomes(&app, account.id, login::LOGGING_IN).await;

    app.put(format!("/accounts/{}/login", account.id))
        .json(json!({ "code": "wrong" }))
        .await
        .assert_redirect();

    let shown = login_becomes(&app, account.id, login::LOGGED_OUT).await;
    assert_eq!(shown.failure.as_deref(), Some("Couldn't log in: Invalid code"));

    app.delete(format!("/accounts/{}/login", account.id))
        .await
        .assert_redirect();
    assert_eq!(app.resolve::<Logins>().await.login(Some(account.id)).failure, None);
}

#[laravel::test]
async fn a_cancelled_login_leaves_the_account_logged_out(app: Application) {
    let (account, dir) = account("work", false).await;

    app.post(format!("/accounts/{}/login", account.id)).await;
    login_becomes(&app, account.id, login::LOGGING_IN).await;

    app.delete(format!("/accounts/{}/login", account.id))
        .await
        .assert_redirect();

    app.get("/accounts").await.assert_ok();
    login_becomes(&app, account.id, login::LOGGED_OUT).await;
    assert!(dir.join("fake-logged-out").exists());

    app.put(format!("/accounts/{}/login", account.id))
        .json(json!({ "code": "good-code" }))
        .await
        .assert_redirect();
    assert!(dir.join("fake-logged-out").exists());
}

#[laravel::test]
async fn a_turn_refused_for_want_of_a_login_waits_until_the_user_logs_in(app: Application) {
    let (account, _) = account("work", false).await;

    app.post("/chats")
        .json(json!({ "prompt": "hello" }))
        .await
        .assert_redirect();
    let chat = latest_session().await;

    session_in_state(chat.id, state::INTERRUPTED).await;
    let notice = transcript(chat.id)
        .await
        .into_iter()
        .find(|event| event.kind == "notice")
        .expect("a Notice");
    assert_eq!(
        notice.data["text"],
        "Claude Code isn't logged in to work. Log in, then send a message to carry on."
    );
    assert_eq!(notice.data["login"], account.id);
    login_becomes(&app, account.id, login::LOGGED_OUT).await;

    app.post(format!("/accounts/{}/login", account.id)).await;
    login_becomes(&app, account.id, login::LOGGING_IN).await;
    app.put(format!("/accounts/{}/login", account.id))
        .json(json!({ "code": "good-code" }))
        .await;
    login_becomes(&app, account.id, login::LOGGED_IN).await;

    app.post(format!("/sessions/{}/messages", chat.id))
        .json(json!({ "text": "carry on" }))
        .await
        .assert_redirect();
    session_in_state(chat.id, state::IDLE).await;
}
