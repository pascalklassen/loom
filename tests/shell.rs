mod support;

use laravel::testing::prelude::*;

#[laravel::test]
async fn the_desktop_app_window_is_told_it_is_in_the_desktop_shell(app: Application) {
    app.get("/")
        .header(
            "user-agent",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0 Loom-Desktop/0.2.0",
        )
        .await
        .assert_inertia()
        .equals("shell", "desktop");
}

#[laravel::test]
async fn any_other_page_is_told_it_is_in_a_browser(app: Application) {
    app.get("/")
        .header(
            "user-agent",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        )
        .await
        .assert_inertia()
        .equals("shell", "browser");

    app.get("/").await.assert_inertia().equals("shell", "browser");
}
