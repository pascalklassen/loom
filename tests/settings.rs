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

async fn stored_token(user: &User) -> Option<String> {
    laravel::db::table("users")
        .filter(laravel::db::col("id").eq(user.id))
        .value::<Option<String>>("github_token")
        .await
        .unwrap()
        .flatten()
}

#[laravel::test(app = served)]
async fn a_valid_github_token_shows_its_login_and_is_never_shown_again(app: Application) {
    let ada = user("ada@example.com").await;

    app.put("/settings/github-token")
        .acting_as(&ada)
        .form([("github_token", "ghp_ada-lovelace")])
        .await
        .assert_redirect()
        .assert_valid(&["github_token"]);

    let ada = User::find(ada.id).await.unwrap().unwrap();
    app.get("/settings")
        .acting_as(&ada)
        .await
        .assert_dont_see("ghp_ada-lovelace")
        .assert_inertia()
        .equals("settings.github_login", "ada-lovelace")
        .missing("settings.github_token");

    assert_eq!(ada.github_login.as_deref(), Some("ada-lovelace"));
    assert_eq!(
        ada.github_token.as_deref().map(String::as_str),
        Some("ghp_ada-lovelace")
    );
}

#[laravel::test(app = served)]
async fn the_github_token_is_stored_encrypted(app: Application) {
    let ada = user("ada@example.com").await;

    app.put("/settings/github-token")
        .acting_as(&ada)
        .form([("github_token", "ghp_ada-lovelace")])
        .await
        .assert_valid(&["github_token"]);

    let stored = stored_token(&ada).await.unwrap();
    assert!(!stored.contains("ghp_ada-lovelace"), "stored in plain text: {stored}");
}

#[laravel::test(app = served)]
async fn an_invalid_github_token_is_refused_and_nothing_is_stored(app: Application) {
    let ada = user("ada@example.com").await;

    let refused = app
        .put("/settings/github-token")
        .acting_as(&ada)
        .form([("github_token", "not-a-token")])
        .await;
    refused.assert_invalid(&["github_token"]);

    app.get("/settings")
        .acting_as(&ada)
        .with_cookies_from(&refused)
        .await
        .assert_dont_see("not-a-token")
        .assert_inertia()
        .equals("settings.github_login", serde_json::Value::Null);

    assert_eq!(stored_token(&ada).await, None);
    assert_eq!(User::find(ada.id).await.unwrap().unwrap().github_login, None);
}

#[laravel::test(app = served)]
async fn an_invalid_github_token_keeps_the_one_already_saved(app: Application) {
    let ada = user("ada@example.com").await;

    app.put("/settings/github-token")
        .acting_as(&ada)
        .form([("github_token", "ghp_ada-lovelace")])
        .await;
    app.put("/settings/github-token")
        .acting_as(&ada)
        .form([("github_token", "not-a-token")])
        .await
        .assert_invalid(&["github_token"]);

    let ada = User::find(ada.id).await.unwrap().unwrap();
    assert_eq!(ada.github_login.as_deref(), Some("ada-lovelace"));
    assert_eq!(
        ada.github_token.as_deref().map(String::as_str),
        Some("ghp_ada-lovelace")
    );
}

#[laravel::test(app = served)]
async fn a_user_replaces_their_github_token(app: Application) {
    let ada = user("ada@example.com").await;

    for token in ["ghp_ada-lovelace", "ghp_countess"] {
        app.put("/settings/github-token")
            .acting_as(&ada)
            .form([("github_token", token)])
            .await
            .assert_valid(&["github_token"]);
    }

    let ada = User::find(ada.id).await.unwrap().unwrap();
    assert_eq!(ada.github_login.as_deref(), Some("countess"));
    assert_eq!(ada.github_token.as_deref().map(String::as_str), Some("ghp_countess"));
}

#[laravel::test(app = served)]
async fn a_user_removes_their_github_token(app: Application) {
    let ada = user("ada@example.com").await;

    app.put("/settings/github-token")
        .acting_as(&ada)
        .form([("github_token", "ghp_ada-lovelace")])
        .await;
    app.delete("/settings/github-token")
        .acting_as(&ada)
        .await
        .assert_redirect();

    let ada = User::find(ada.id).await.unwrap().unwrap();
    app.get("/settings")
        .acting_as(&ada)
        .await
        .assert_inertia()
        .equals("settings.github_login", serde_json::Value::Null);

    assert_eq!(stored_token(&ada).await, None);
}

#[laravel::test]
async fn any_other_loom_takes_no_github_token(app: Application) {
    app.put("/settings/github-token")
        .form([("github_token", "ghp_ada-lovelace")])
        .await
        .assert_not_found();
    app.delete("/settings/github-token").await.assert_not_found();

    let implicit = User::find_implicit().await.unwrap();
    assert_eq!(implicit.github_login, None);
    assert_eq!(stored_token(&implicit).await, None);
}
