use app::models::User;
use laravel::model::create;
use laravel::testing::prelude::*;

fn served() -> Application {
    app::testing::create_with([("LOOM_SERVED", "true".to_owned())])
}

async fn user(email: &str) -> User {
    create!(User::factory() { name: "Ada", email: email, password: "a long password" })
        .await
        .unwrap()
}

#[laravel::test(app = served)]
async fn a_user_opens_their_settings(app: Application) {
    let ada = user("ada@example.com").await;

    app.get("/settings")
        .acting_as(&ada)
        .await
        .assert_inertia()
        .component("Settings/Edit")
        .equals("settings.name", "Ada")
        .equals("settings.email", "ada@example.com");
}

#[laravel::test(app = served)]
async fn a_user_changes_their_name_and_email_and_the_sidebar_shows_the_new_name(app: Application) {
    let ada = user("ada@example.com").await;

    app.put("/settings")
        .acting_as(&ada)
        .form([("name", "Ada Lovelace"), ("email", "Lovelace@Example.com")])
        .await
        .assert_redirect()
        .assert_valid(&["name", "email"]);

    let ada = User::find(ada.id).await.unwrap().unwrap();
    assert_eq!(ada.name, "Ada Lovelace");
    assert_eq!(ada.email, "lovelace@example.com");

    app.get("/")
        .acting_as(&ada)
        .await
        .assert_inertia()
        .equals("user.name", "Ada Lovelace");
}

#[laravel::test(app = served)]
async fn a_user_keeps_their_own_email(app: Application) {
    let ada = user("ada@example.com").await;

    app.put("/settings")
        .acting_as(&ada)
        .form([("name", "Ada Lovelace"), ("email", "ada@example.com")])
        .await
        .assert_valid(&["name", "email"]);

    assert_eq!(User::find(ada.id).await.unwrap().unwrap().name, "Ada Lovelace");
}

#[laravel::test(app = served)]
async fn an_email_another_user_has_is_refused_removed_or_not(app: Application) {
    let ada = user("ada@example.com").await;
    user("grace@example.com").await;
    create!(User::factory().removed() { email: "gone@example.com" })
        .await
        .unwrap();

    for taken in ["grace@example.com", "Gone@example.com"] {
        app.put("/settings")
            .acting_as(&ada)
            .form([("name", "Ada"), ("email", taken)])
            .await
            .assert_invalid(&["email"]);
    }

    assert_eq!(User::find(ada.id).await.unwrap().unwrap().email, "ada@example.com");
}

#[laravel::test(app = served)]
async fn a_user_changes_their_password_and_signs_in_with_the_new_one(app: Application) {
    user("ada@example.com").await;

    let signed_in = app
        .post("/sign-in")
        .form([("email", "ada@example.com"), ("password", "a long password")])
        .await;

    let changed = app
        .put("/settings/password")
        .with_cookies_from(&signed_in)
        .form([
            ("current_password", "a long password"),
            ("password", "a new password"),
            ("password_confirmation", "a new password"),
        ])
        .await;
    changed
        .assert_redirect()
        .assert_valid(&["current_password", "password"]);

    app.get("/settings")
        .with_cookies_from(&changed)
        .await
        .assert_inertia()
        .component("Settings/Edit");

    app.delete("/sign-in").with_cookies_from(&changed).await;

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
async fn a_password_change_needs_the_current_password(app: Application) {
    let ada = user("ada@example.com").await;

    app.put("/settings/password")
        .acting_as(&ada)
        .form([
            ("current_password", "a wrong password"),
            ("password", "a new password"),
            ("password_confirmation", "a new password"),
        ])
        .await
        .assert_invalid(&["current_password"]);

    app.post("/sign-in")
        .form([("email", "ada@example.com"), ("password", "a long password")])
        .await
        .assert_authenticated();
}

#[laravel::test]
async fn any_other_loom_offers_no_settings(app: Application) {
    app.get("/settings").await.assert_not_found();
    app.put("/settings")
        .form([("name", "Ada"), ("email", "ada@example.com")])
        .await
        .assert_not_found();
    app.put("/settings/password")
        .form([
            ("current_password", ""),
            ("password", "a new password"),
            ("password_confirmation", "a new password"),
        ])
        .await
        .assert_not_found();

    assert_eq!(User::find_implicit().await.unwrap().name, "Loom");
}
