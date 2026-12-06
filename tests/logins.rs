mod support;

use std::path::PathBuf;

use app::models::session::state;
use app::models::{Profile, User};
use app::sessions::Logins;
use app::sessions::logins::{Login, state as login};
use laravel::model::create;
use laravel::testing::prelude::*;
use support::{eventually, latest_session, session_in_state, transcript};

/// A Profile whose config dir the fake Claude Code reads as logged in or out.
async fn profile(name: &str, logged_in: bool) -> (Profile, PathBuf) {
    let dir = std::env::temp_dir().join(format!("loom-test-{name}-{}", laravel::str::random(8)));
    std::fs::create_dir_all(&dir).unwrap();

    if !logged_in {
        std::fs::write(dir.join("fake-logged-out"), "").unwrap();
    }

    let profile = create!(Profile {
        user_id: (User::find_implicit().await.unwrap().id),
        name: name,
        config_dir: (dir.display().to_string()),
        current: true,
    })
    .await
    .unwrap();

    (profile, dir)
}

async fn login_becomes(app: &Application, profile_id: i64, wanted: &str) -> Login {
    let logins = app.resolve::<Logins>().await;

    eventually(&format!("the login to be {wanted}"), async || {
        Some(logins.login(Some(profile_id))).filter(|login| login.state == wanted)
    })
    .await
}

#[laravel::test]
async fn each_profiles_login_shows_once_claude_code_has_said(app: Application) {
    let (profile, _) = profile("work", false).await;

    app.get("/profiles").await.assert_ok();
    login_becomes(&app, profile.id, login::LOGGED_OUT).await;

    app.get("/profiles")
        .await
        .assert_inertia()
        .equals("profiles.0.login.state", "logged_out")
        .equals("login.state", "logged_out")
        .equals("profiles.0.login.email", serde_json::Value::Null);
}

#[laravel::test]
async fn a_logged_in_profile_names_who_it_is_logged_in_as(app: Application) {
    let (profile, _) = profile("work", true).await;

    app.get("/").await.assert_ok();
    let shown = login_becomes(&app, profile.id, login::LOGGED_IN).await;

    assert_eq!(shown.email.as_deref(), Some("fake@example.test"));
    assert_eq!(shown.plan.as_deref(), Some("max"));
}

#[laravel::test]
async fn the_user_logs_in_from_loom_with_the_code_the_login_page_shows(app: Application) {
    let (profile, dir) = profile("work", false).await;

    app.post(format!("/profiles/{}/login", profile.id))
        .await
        .assert_redirect();

    let logging_in = eventually("the login page", async || {
        let shown = app.resolve::<Logins>().await.login(Some(profile.id));
        shown.url.is_some().then_some(shown)
    })
    .await;
    assert_eq!(logging_in.state, login::LOGGING_IN);
    assert_eq!(
        logging_in.url.as_deref(),
        Some("https://claude.test/oauth/authorize?state=fake")
    );

    app.put(format!("/profiles/{}/login", profile.id))
        .json(json!({ "code": "good-code" }))
        .await
        .assert_redirect();

    let shown = login_becomes(&app, profile.id, login::LOGGED_IN).await;
    assert_eq!(shown.email.as_deref(), Some("fake@example.test"));
    assert!(!dir.join("fake-logged-out").exists());
}

#[laravel::test]
async fn a_failed_login_says_why(app: Application) {
    let (profile, _) = profile("work", false).await;

    app.post(format!("/profiles/{}/login", profile.id)).await;
    login_becomes(&app, profile.id, login::LOGGING_IN).await;

    app.put(format!("/profiles/{}/login", profile.id))
        .json(json!({ "code": "wrong" }))
        .await
        .assert_redirect();

    let shown = login_becomes(&app, profile.id, login::LOGGED_OUT).await;
    assert_eq!(shown.failure.as_deref(), Some("Couldn't log in: Invalid code"));

    app.delete(format!("/profiles/{}/login", profile.id))
        .await
        .assert_redirect();
    assert_eq!(app.resolve::<Logins>().await.login(Some(profile.id)).failure, None);
}

#[laravel::test]
async fn a_cancelled_login_leaves_the_profile_logged_out(app: Application) {
    let (profile, dir) = profile("work", false).await;

    app.post(format!("/profiles/{}/login", profile.id)).await;
    login_becomes(&app, profile.id, login::LOGGING_IN).await;

    app.delete(format!("/profiles/{}/login", profile.id))
        .await
        .assert_redirect();

    app.get("/profiles").await.assert_ok();
    login_becomes(&app, profile.id, login::LOGGED_OUT).await;
    assert!(dir.join("fake-logged-out").exists());

    app.put(format!("/profiles/{}/login", profile.id))
        .json(json!({ "code": "good-code" }))
        .await
        .assert_redirect();
    assert!(dir.join("fake-logged-out").exists());
}

#[laravel::test]
async fn a_turn_refused_for_want_of_a_login_waits_until_the_user_logs_in(app: Application) {
    let (profile, _) = profile("work", false).await;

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
    assert_eq!(notice.data["login"], profile.id);
    login_becomes(&app, profile.id, login::LOGGED_OUT).await;

    app.post(format!("/profiles/{}/login", profile.id)).await;
    login_becomes(&app, profile.id, login::LOGGING_IN).await;
    app.put(format!("/profiles/{}/login", profile.id))
        .json(json!({ "code": "good-code" }))
        .await;
    login_becomes(&app, profile.id, login::LOGGED_IN).await;

    app.post(format!("/sessions/{}/messages", chat.id))
        .json(json!({ "text": "carry on" }))
        .await
        .assert_redirect();
    session_in_state(chat.id, state::IDLE).await;
}
