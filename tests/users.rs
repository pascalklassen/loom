use app::models::User;
use laravel::model::create;
use laravel::testing::prelude::*;
use serde_json::Value;

fn served() -> Application {
    app::testing::create_with([("LOOM_SERVED", "true".to_owned())])
}

async fn user(email: &str) -> User {
    create!(User::factory() { email: email, password: "a long password" })
        .await
        .unwrap()
}

#[laravel::test(app = served)]
async fn a_served_loom_sends_guests_to_sign_in(app: Application) {
    for page in ["/", "/projects", "/accounts", "/sessions/1"] {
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
