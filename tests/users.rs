mod support;

use app::models::session::state;
use app::models::{Session, User};
use app::sessions::SessionHub;
use laravel::model::{create, update};
use laravel::testing::prelude::*;
use serde_json::Value;
use support::{latest_session, session_in_state, transcript};

fn served() -> Application {
    app::testing::create_with([("LOOM_SERVED", "true".to_owned())])
}

async fn user(email: &str) -> User {
    support::with_profile(
        create!(User::factory() { email: email, password: "a long password" })
            .await
            .unwrap(),
    )
    .await
}

#[laravel::test(app = served)]
async fn a_served_loom_sends_guests_to_sign_in(app: Application) {
    for page in ["/", "/projects", "/profiles", "/sessions/1"] {
        app.get(page).await.assert_redirect_to("/sign-in");
    }

    app.get("/sign-in").await.assert_inertia().component("SignIn");
}

#[laravel::test]
async fn any_other_loom_acts_as_the_implicit_user_without_signing_in(app: Application) {
    app.get("/")
        .await
        .assert_inertia()
        .component("Home")
        .equals("user.name", "Loom");

    app.get("/sign-in").await.assert_redirect_to("/");
}

#[laravel::test(app = served)]
async fn a_user_signs_in_and_out(app: Application) {
    let ada = user("ada@example.com").await;

    let signed_in = app
        .post("/sign-in")
        .form([("email", "Ada@example.com"), ("password", "a long password")])
        .await;
    signed_in.assert_redirect_to("/").assert_authenticated_as(&ada);

    app.get("/")
        .with_cookies_from(&signed_in)
        .await
        .assert_inertia()
        .equals("user.name", ada.name.as_str());

    let signed_out = app.delete("/sign-in").with_cookies_from(&signed_in).await;
    signed_out.assert_redirect_to("/sign-in");

    app.get("/")
        .with_cookies_from(&signed_out)
        .await
        .assert_redirect_to("/sign-in");
}

#[laravel::test(app = served)]
async fn a_wrong_password_signs_no_one_in(app: Application) {
    user("ada@example.com").await;

    app.post("/sign-in")
        .form([("email", "ada@example.com"), ("password", "a wrong password")])
        .await
        .assert_invalid(&["email"])
        .assert_guest();
}

#[laravel::test(app = served)]
async fn repeated_failed_sign_ins_are_rate_limited(app: Application) {
    user("ada@example.com").await;

    for _ in 0..5 {
        app.post("/sign-in")
            .form([("email", "ada@example.com"), ("password", "a wrong password")])
            .await
            .assert_invalid(&["email"]);
    }

    app.post("/sign-in")
        .form([("email", "ada@example.com"), ("password", "a long password")])
        .await
        .assert_status(429)
        .assert_guest();
}

#[laravel::test(app = served)]
async fn a_removed_user_and_the_implicit_user_cannot_sign_in(app: Application) {
    create!(User::factory().removed() { email: "gone@example.com", password: "a long password" })
        .await
        .unwrap();

    app.post("/sign-in")
        .form([("email", "gone@example.com"), ("password", "a long password")])
        .await
        .assert_invalid(&["email"])
        .assert_guest();

    let implicit = User::find_implicit().await.unwrap();
    app.post("/sign-in")
        .form([("email", implicit.email.as_str()), ("password", "")])
        .await
        .assert_guest();
}

#[laravel::test(app = served)]
async fn a_removed_user_is_sent_to_sign_in(app: Application) {
    let gone = create!(User::factory().removed() { email: "gone@example.com" })
        .await
        .unwrap();

    app.get("/").acting_as(&gone).await.assert_redirect_to("/sign-in");
}

#[laravel::test(app = served)]
async fn a_served_loom_shares_no_update_status(app: Application) {
    let ada = user("ada@example.com").await;

    let page = app.get("/").acting_as(&ada).await;
    let page = page.assert_inertia();
    let loom = page.prop("loom").expect("the loom prop");

    assert_eq!(loom["served"], Value::Bool(true));
    assert!(loom.get("update").is_none(), "no update status: {loom}");

    app.post("/update/installation")
        .acting_as(&ada)
        .json(json!({ "now": true }))
        .await
        .assert_not_found();
}

#[laravel::test(app = served)]
async fn the_console_adds_a_user_who_can_sign_in(app: Application) {
    app.command_args(["user:add", "Ada", "Ada@Example.com", "--password", "a long password"])
        .await
        .assert_successful();
    app.command_args(["user:add", "Ada", "ada@example.com", "--password", "another one"])
        .await
        .assert_failed();

    app.post("/sign-in")
        .form([("email", "ada@example.com"), ("password", "a long password")])
        .await
        .assert_redirect_to("/")
        .assert_authenticated();
}

#[laravel::test(app = served)]
async fn the_console_asks_for_a_password_it_is_not_given(app: Application) {
    app.command("user:add Ada ada@example.com")
        .expects_password("Choose a password", "a long password")
        .await
        .assert_successful();

    app.post("/sign-in")
        .form([("email", "ada@example.com"), ("password", "a long password")])
        .await
        .assert_authenticated();
}

#[laravel::test(app = served)]
async fn the_console_resets_a_users_password_by_email(app: Application) {
    user("ada@example.com").await;

    app.command_args(["user:password", "ada@example.com", "--password", "a new password"])
        .await
        .assert_successful();
    app.command_args(["user:password", "nobody@example.com", "--password", "a new password"])
        .await
        .assert_failed();

    app.post("/sign-in")
        .form([("email", "ada@example.com"), ("password", "a long password")])
        .await
        .assert_guest();
    app.post("/sign-in")
        .form([("email", "ada@example.com"), ("password", "a new password")])
        .await
        .assert_authenticated();
}

#[laravel::test(app = served)]
async fn a_sign_in_lasts_about_a_month(app: Application) {
    user("ada@example.com").await;

    let signed_in = app
        .post("/sign-in")
        .form([("email", "ada@example.com"), ("password", "a long password")])
        .await;

    app.travel(29.days());
    let later = app.get("/").with_cookies_from(&signed_in).await;
    later.assert_inertia().component("Home");

    app.travel(31.days());
    app.get("/")
        .with_cookies_from(&later)
        .await
        .assert_redirect_to("/sign-in");
}

#[laravel::test(app = served)]
async fn a_user_adds_a_user_who_can_then_sign_in(app: Application) {
    let ada = user("ada@example.com").await;

    app.post("/users")
        .acting_as(&ada)
        .form([
            ("name", "Grace"),
            ("email", "Grace@example.com"),
            ("password", "a starting password"),
        ])
        .await
        .assert_redirect();

    app.get("/users")
        .acting_as(&ada)
        .await
        .assert_inertia()
        .component("Users/Index")
        .equals("users.0.name", "Grace")
        .equals("users.0.email", "grace@example.com");

    app.post("/sign-in")
        .form([("email", "grace@example.com"), ("password", "a starting password")])
        .await
        .assert_authenticated();
}

#[laravel::test(app = served)]
async fn adding_a_user_with_a_removed_users_email_is_refused(app: Application) {
    let ada = user("ada@example.com").await;
    create!(User::factory().removed() { email: "gone@example.com" })
        .await
        .unwrap();

    app.post("/users")
        .acting_as(&ada)
        .form([
            ("name", "Someone"),
            ("email", "Gone@example.com"),
            ("password", "a starting password"),
        ])
        .await
        .assert_invalid(&["email"]);
}

#[laravel::test(app = served)]
async fn the_users_page_never_shows_the_implicit_user_or_the_signed_in_user(app: Application) {
    let ada = user("ada@example.com").await;
    user("grace@example.com").await;
    let implicit = User::find_implicit().await.unwrap();

    let page = app.get("/users").acting_as(&ada).await;
    let page = page.assert_inertia();
    let users = page.prop("users").expect("the users prop");
    let emails: Vec<_> = users
        .as_array()
        .unwrap()
        .iter()
        .map(|user| user["email"].clone())
        .collect();

    assert_eq!(emails, [json!("grace@example.com")]);

    for action in [
        app.delete(format!("/users/{}", implicit.id)).acting_as(&ada).await,
        app.post(format!("/users/{}/restoration", implicit.id))
            .acting_as(&ada)
            .await,
        app.put(format!("/users/{}/password", implicit.id))
            .acting_as(&ada)
            .form([("password", "a new password")])
            .await,
    ] {
        action.assert_not_found();
    }
}

#[laravel::test]
async fn a_desktop_loom_has_no_users_page(app: Application) {
    app.get("/users").await.assert_not_found();
}

#[laravel::test(app = served)]
async fn resetting_another_users_password_lets_them_sign_in_with_the_new_one(app: Application) {
    let ada = user("ada@example.com").await;
    let grace = user("grace@example.com").await;

    app.put(format!("/users/{}/password", grace.id))
        .acting_as(&ada)
        .form([("password", "a new password")])
        .await
        .assert_redirect();

    app.post("/sign-in")
        .form([("email", "grace@example.com"), ("password", "a long password")])
        .await
        .assert_guest();
    app.post("/sign-in")
        .form([("email", "grace@example.com"), ("password", "a new password")])
        .await
        .assert_authenticated_as(&grace);
}

fn served_with_database_sessions() -> Application {
    app::testing::create_with([
        ("LOOM_SERVED", "true".to_owned()),
        ("SESSION_DRIVER", "database".to_owned()),
    ])
}

/// Grace's Chat, whose turn is still working.
async fn working_chat_of(app: &Application, grace: &User) -> Session {
    app.post("/chats")
        .acting_as(grace)
        .json(json!({ "prompt": "hang forever" }))
        .await
        .assert_redirect();
    let chat = latest_session().await;
    update!(Session::query().filter(Session::id.eq(chat.id)) { user_id: grace.id })
        .await
        .unwrap();

    session_in_state(chat.id, state::WORKING).await
}

#[laravel::test(app = served_with_database_sessions)]
async fn removing_a_user_stops_their_processes_and_signs_them_out_but_keeps_their_work(app: Application) {
    let ada = user("ada@example.com").await;
    let grace = user("grace@example.com").await;
    let chat = working_chat_of(&app, &grace).await;
    let said = transcript(chat.id).await.len();

    let signed_in = app
        .post("/sign-in")
        .form([("email", "grace@example.com"), ("password", "a long password")])
        .await;
    signed_in.assert_authenticated_as(&grace);

    app.delete(format!("/users/{}", grace.id))
        .acting_as(&ada)
        .await
        .assert_redirect();

    let hub = app.resolve::<SessionHub>().await;
    assert!(!hub.is_running(chat.id));
    let chat = session_in_state(chat.id, state::INTERRUPTED).await;
    assert_eq!(chat.title, "hang forever");
    assert!(
        transcript(chat.id).await.len() > said,
        "the Transcript says why it stopped"
    );

    app.get("/")
        .with_cookies_from(&signed_in)
        .await
        .assert_redirect_to("/sign-in");
    app.post("/sign-in")
        .form([("email", "grace@example.com"), ("password", "a long password")])
        .await
        .assert_guest();

    let page = app.get("/users").acting_as(&ada).await;
    page.assert_inertia().equals("users.0.removed", true);

    app.post(format!("/users/{}/restoration", grace.id))
        .acting_as(&ada)
        .await
        .assert_redirect();

    app.get("/")
        .with_cookies_from(&signed_in)
        .await
        .assert_redirect_to("/sign-in");

    let back = app
        .post("/sign-in")
        .form([("email", "grace@example.com"), ("password", "a long password")])
        .await;
    back.assert_authenticated_as(&grace);
    app.get(format!("/sessions/{}", chat.id))
        .with_cookies_from(&back)
        .await
        .assert_inertia()
        .equals("session.title", "hang forever");
}

#[laravel::test(app = served)]
async fn removing_a_user_leaves_their_idle_sessions_idle(app: Application) {
    let ada = user("ada@example.com").await;
    let grace = user("grace@example.com").await;
    app.post("/chats")
        .acting_as(&grace)
        .json(json!({ "prompt": "hello" }))
        .await
        .assert_redirect();
    let chat = latest_session().await;
    update!(Session::query().filter(Session::id.eq(chat.id)) { user_id: grace.id })
        .await
        .unwrap();
    session_in_state(chat.id, state::IDLE).await;

    app.delete(format!("/users/{}", grace.id))
        .acting_as(&ada)
        .await
        .assert_redirect();

    assert!(!app.resolve::<SessionHub>().await.is_running(chat.id));
    assert_eq!(Session::find_or_fail(chat.id).await.unwrap().state, state::IDLE);
}

#[laravel::test(app = served)]
async fn a_removed_users_open_live_updates_end_with_their_sign_in(app: Application) {
    let ada = user("ada@example.com").await;
    let grace = user("grace@example.com").await;
    let chat = working_chat_of(&app, &grace).await;

    let streams = async {
        tokio::join!(
            app.get("/events").acting_as(&grace),
            app.get(format!("/sessions/{}/events", chat.id)).acting_as(&grace),
        )
    };
    let removal = async {
        tokio::time::sleep(std::time::Duration::from_millis(300)).await;
        app.delete(format!("/users/{}", grace.id))
            .acting_as(&ada)
            .await
            .assert_redirect();
    };

    let ((changes, transcript), ()) = tokio::time::timeout(std::time::Duration::from_secs(20), async {
        tokio::join!(streams, removal)
    })
    .await
    .expect("a removed User's streams to end");

    changes.assert_ok();
    transcript.assert_ok();
    assert!(
        changes.text().contains("users"),
        "her pages hear of it: {}",
        changes.text()
    );
}
