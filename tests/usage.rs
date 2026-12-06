mod support;

use app::models::session::state;
use app::models::{Profile, UsageSample, User};
use app::sessions::SessionHub;
use laravel::model::create;
use laravel::testing::prelude::*;
use support::{eventually, latest_session, session_in_state, transcript};

async fn chat(app: &Application, prompt: &str) -> i64 {
    app.post("/chats")
        .json(json!({ "prompt": prompt }))
        .await
        .assert_redirect();

    latest_session().await.id
}

async fn profile(name: &str, current: bool) -> Profile {
    create!(Profile {
        user_id: (User::find_implicit().await.unwrap().id),
        name: name,
        config_dir: (format!("C:/profiles/{name}")),
        current: current,
    })
    .await
    .unwrap()
}

async fn notices(session_id: i64) -> Vec<String> {
    transcript(session_id)
        .await
        .iter()
        .filter(|event| event.kind == "notice")
        .map(|event| event.data["text"].as_str().unwrap().to_owned())
        .collect()
}

#[laravel::test]
async fn what_a_turn_reports_of_the_usage_limit_shows_on_every_page(app: Application) {
    let session_id = chat(&app, "report usage").await;
    session_in_state(session_id, state::IDLE).await;

    app.get("/projects")
        .await
        .assert_inertia()
        .equals("usage.windows.0.kind", "five_hour")
        .equals("usage.windows.0.used", 50.0)
        .equals("usage.windows.1.kind", "seven_day")
        .equals("usage.windows.1.used", 10.0)
        .equals("usage.on_credits", false);
}

#[laravel::test]
async fn a_window_whose_reset_has_passed_shows_as_unused(app: Application) {
    let session_id = chat(&app, "report usage").await;
    session_in_state(session_id, state::IDLE).await;

    app.travel(6.hours());

    app.get("/projects")
        .await
        .assert_inertia()
        .equals("usage.windows.0.kind", "five_hour")
        .equals("usage.windows.0.used", 0.0);
}

#[laravel::test]
async fn before_any_session_has_run_loom_asks_claude_code_for_the_usage(app: Application) {
    app.get("/").await.assert_ok();

    let hub = app.resolve::<SessionHub>().await;
    eventually("Claude Code's answer about the usage", async || {
        hub.usage(None)
            .windows
            .first()
            .filter(|window| window.used == 42.0)
            .map(|_| ())
    })
    .await;

    app.get("/projects")
        .await
        .assert_inertia()
        .equals("usage.windows.0.used", 42.0)
        .equals("usage.windows.1.kind", "seven_day");
}

#[laravel::test]
async fn a_session_that_reaches_the_limit_is_interrupted_and_says_when_it_resets(app: Application) {
    let session_id = chat(&app, "hit the limit").await;
    session_in_state(session_id, state::INTERRUPTED).await;

    let notices = notices(session_id).await;
    assert_eq!(notices.len(), 1, "{notices:?}");
    assert!(
        notices[0].starts_with("Usage limit reached. It resets at "),
        "{notices:?}"
    );
}

#[laravel::test]
async fn a_session_on_usage_credits_carries_on_and_says_so_once(app: Application) {
    let session_id = chat(&app, "spend credits").await;
    session_in_state(session_id, state::IDLE).await;

    app.post(format!("/sessions/{session_id}/messages"))
        .json(json!({ "text": "spend credits again" }))
        .await
        .assert_redirect();
    eventually("the second turn", async || {
        (transcript(session_id).await.len() >= 6).then_some(())
    })
    .await;
    session_in_state(session_id, state::IDLE).await;

    assert_eq!(
        notices(session_id).await,
        ["The Usage limit is reached, so this Session now runs on Usage credits."]
    );
    app.get("/projects")
        .await
        .assert_inertia()
        .equals("usage.on_credits", true);
}

#[laravel::test]
async fn loom_learns_what_a_dollar_of_work_uses_of_the_window(app: Application) {
    let session_id = chat(&app, "report usage").await;
    session_in_state(session_id, state::IDLE).await;

    app.post(format!("/sessions/{session_id}/messages"))
        .json(json!({ "text": "report usage again" }))
        .await
        .assert_redirect();

    let sample = eventually("a sample of the window's movement", async || {
        UsageSample::query().first().await.unwrap()
    })
    .await;

    assert_eq!(
        (sample.window.as_str(), sample.percent, sample.cost_usd),
        ("five_hour", 5.0, 1.0)
    );
}

#[laravel::test]
async fn each_profile_has_its_own_usage_limit_and_pages_show_the_current_ones(app: Application) {
    let personal = profile("personal", true).await;
    let work = profile("work", false).await;

    let session_id = chat(&app, "report usage").await;
    session_in_state(session_id, state::IDLE).await;

    app.put("/current-profile")
        .json(json!({ "profile_id": work.id }))
        .await
        .assert_redirect();
    app.get("/").await.assert_ok();

    let hub = app.resolve::<SessionHub>().await;
    eventually("Claude Code's answer about the work Profile's usage", async || {
        hub.usage(Some(work.id))
            .windows
            .first()
            .filter(|window| window.used == 42.0)
            .map(|_| ())
    })
    .await;

    app.get("/projects")
        .await
        .assert_inertia()
        .equals("usage.windows.0.used", 42.0)
        .equals("profiles.0.name", "personal")
        .equals("profiles.0.current", false)
        .equals("profiles.0.usage.windows.0.used", 50.0)
        .equals("profiles.1.name", "work")
        .equals("profiles.1.current", true);
    assert_eq!(hub.usage(Some(personal.id)).windows[0].used, 50.0);
}

#[laravel::test]
async fn a_sample_belongs_to_the_profile_its_session_ran_under(app: Application) {
    let personal = profile("personal", true).await;

    let session_id = chat(&app, "report usage").await;
    session_in_state(session_id, state::IDLE).await;
    app.post(format!("/sessions/{session_id}/messages"))
        .json(json!({ "text": "report usage again" }))
        .await
        .assert_redirect();

    let sample = eventually("a sample of the window's movement", async || {
        UsageSample::query().first().await.unwrap()
    })
    .await;

    assert_eq!(sample.profile_id, Some(personal.id));
}
