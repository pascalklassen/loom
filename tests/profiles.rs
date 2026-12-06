mod support;

use app::models::session::state;
use app::models::{Profile, Session, UsageSample, User};
use app::sessions::SessionHub;
use laravel::model::create;
use laravel::testing::prelude::*;
use support::{database_from_before_ownership, eventually, latest_session, session_in_state, transcript};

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

/// The fake Claude Code answers "which profile" with the config dir it runs under.
async fn reported_config(session_id: i64, nth: usize) -> String {
    eventually("Claude Code to say which config dir it runs under", async || {
        transcript(session_id)
            .await
            .iter()
            .filter_map(|event| event.data["text"].as_str())
            .filter(|text| text.starts_with("config "))
            .nth(nth)
            .map(str::to_owned)
    })
    .await
}

#[laravel::test]
async fn a_chat_runs_under_the_current_profile(app: Application) {
    profile("personal", false).await;
    let work = profile("work", true).await;

    app.post("/chats")
        .json(json!({ "prompt": "which profile" }))
        .await
        .assert_redirect();
    let chat = latest_session().await;

    assert_eq!(chat.profile_id, Some(work.id));
    assert_eq!(reported_config(chat.id, 0).await, "config C:/profiles/work");

    app.get(format!("/sessions/{}", chat.id))
        .await
        .assert_inertia()
        .component("Sessions/Show")
        .equals("details.profile", "work")
        .equals("details.branch", serde_json::Value::Null);
}

#[laravel::test]
async fn a_session_keeps_its_profile_after_a_switch(app: Application) {
    let personal = profile("personal", true).await;
    let work = profile("work", false).await;

    app.post("/chats")
        .json(json!({ "prompt": "which profile" }))
        .await
        .assert_redirect();
    let first = latest_session().await;
    session_in_state(first.id, state::IDLE).await;

    app.put("/current-profile")
        .json(json!({ "profile_id": work.id }))
        .await
        .assert_redirect();

    // A Session whose process was let go starts Claude Code afresh with its next message.
    app.resolve::<SessionHub>().await.stop_process(first.id);
    app.post(format!("/sessions/{}/messages", first.id))
        .json(json!({ "text": "which profile" }))
        .await
        .assert_redirect();
    assert_eq!(reported_config(first.id, 1).await, "config C:/profiles/personal");

    app.post("/chats")
        .json(json!({ "prompt": "which profile" }))
        .await
        .assert_redirect();
    let second = latest_session().await;

    assert_eq!(second.profile_id, Some(work.id));
    assert_eq!(reported_config(second.id, 0).await, "config C:/profiles/work");
    assert!(!Profile::find_or_fail(personal.id).await.unwrap().current);
}

#[laravel::test]
async fn a_profile_can_be_renamed_but_not_to_a_name_in_use(app: Application) {
    let personal = profile("personal", true).await;
    profile("work", false).await;

    app.put(format!("/profiles/{}", personal.id))
        .json(json!({ "name": "private" }))
        .await
        .assert_redirect();
    assert_eq!(Profile::find_or_fail(personal.id).await.unwrap().name, "private");

    app.put(format!("/profiles/{}", personal.id))
        .json(json!({ "name": "work" }))
        .await
        .assert_invalid(&["name"]);
}

#[laravel::test]
async fn a_profile_is_removed_only_once_its_sessions_have_ended(app: Application) {
    let personal = profile("personal", true).await;
    let work = profile("work", false).await;
    let config_dir = std::env::temp_dir().join(format!("loom-test-profile-{}", laravel::str::random(8)));
    std::fs::create_dir_all(&config_dir).unwrap();
    laravel::model::update!(Profile::query().filter(Profile::id.eq(personal.id)) {
        config_dir: config_dir.display().to_string()
    })
    .await
    .unwrap();

    app.post("/chats")
        .json(json!({ "prompt": "hello" }))
        .await
        .assert_redirect();
    let chat = latest_session().await;
    session_in_state(chat.id, state::IDLE).await;
    app.put("/current-profile")
        .json(json!({ "profile_id": work.id }))
        .await
        .assert_redirect();

    app.delete(format!("/profiles/{}", personal.id)).await.assert_redirect();
    assert!(Profile::find(personal.id).await.unwrap().is_some());

    app.delete(format!("/sessions/{}", chat.id)).await.assert_redirect();
    app.delete(format!("/profiles/{}", personal.id)).await.assert_redirect();

    assert!(Profile::find(personal.id).await.unwrap().is_none());
    assert!(config_dir.is_dir(), "Loom never deletes a config dir");
}

#[laravel::test]
async fn the_current_profile_is_not_removed_while_others_remain(app: Application) {
    let personal = profile("personal", true).await;
    profile("work", false).await;

    app.delete(format!("/profiles/{}", personal.id)).await.assert_redirect();

    assert!(Profile::find(personal.id).await.unwrap().is_some());
}

fn folder(name: &str) -> std::path::PathBuf {
    let path = std::env::temp_dir().join(format!("loom-test-{name}-{}", laravel::str::random(8)));
    std::fs::create_dir_all(&path).unwrap();
    path
}

async fn session_from_before_profiles(claude_session_id: &str) -> Session {
    create!(Session {
        user_id: (User::find_implicit().await.unwrap().id),
        kind: "chat",
        title: "Before Profiles",
        cwd: "C:/somewhere",
        claude_session_id: claude_session_id,
        mcp_token: (laravel::str::random(40)),
        state: state::IDLE,
        permission_mode: "default",
    })
    .await
    .unwrap()
}

#[laravel::test]
async fn adopting_a_config_dir_claims_the_sessions_it_holds(app: Application) {
    let config_dir = folder("adopted");
    std::fs::create_dir_all(config_dir.join("projects/C--somewhere")).unwrap();
    std::fs::write(config_dir.join("projects/C--somewhere/held-here.jsonl"), "").unwrap();
    let held = session_from_before_profiles("held-here").await;
    let elsewhere = session_from_before_profiles("held-elsewhere").await;
    create!(UsageSample {
        window: "five_hour",
        percent: 5.0,
        cost_usd: 1.0,
        created_at: laravel::now(),
    })
    .await
    .unwrap();

    app.command_args(["profile:add", "personal", "--dir", &config_dir.display().to_string()])
        .await
        .assert_successful();

    let personal = Profile::first_where(Profile::name.eq("personal"))
        .await
        .unwrap()
        .unwrap();
    assert!(personal.current, "the first Profile becomes the Current Profile");
    assert_eq!(std::path::PathBuf::from(&personal.config_dir), config_dir);
    assert_eq!(
        Session::find_or_fail(held.id).await.unwrap().profile_id,
        Some(personal.id)
    );
    assert_eq!(Session::find_or_fail(elsewhere.id).await.unwrap().profile_id, None);
    assert_eq!(
        UsageSample::query().first().await.unwrap().unwrap().profile_id,
        Some(personal.id)
    );
}

#[laravel::test]
async fn the_terminal_asks_for_the_current_profiles_config_dir(app: Application) {
    profile("personal", true).await;
    profile("work", false).await;

    app.command("profile:path")
        .await
        .assert_successful()
        .assert_output_contains("C:/profiles/personal");

    app.command("profile:use work").await.assert_successful();

    app.command("profile:path")
        .await
        .assert_successful()
        .assert_output_contains("C:/profiles/work");
    app.command("profile:path personal")
        .await
        .assert_successful()
        .assert_output_contains("C:/profiles/personal");
}

#[laravel::test]
async fn a_new_profile_gets_a_config_dir_of_its_own_with_another_profiles_setup(app: Application) {
    let personal_dir = folder("personal");
    std::fs::write(personal_dir.join("settings.json"), "{\"theme\":\"dark\"}").unwrap();
    std::fs::write(personal_dir.join(".credentials.json"), "secret").unwrap();
    std::fs::create_dir_all(personal_dir.join("skills/mine")).unwrap();
    std::fs::write(personal_dir.join("skills/mine/SKILL.md"), "# Mine").unwrap();
    app.command_args(["profile:add", "personal", "--dir", &personal_dir.display().to_string()])
        .await
        .assert_successful();

    app.command("profile:add work --from personal")
        .expects_confirmation("Start Claude Code to log in to work now?", false)
        .await
        .assert_successful();

    let work = Profile::first_where(Profile::name.eq("work")).await.unwrap().unwrap();
    let work_dir = std::path::PathBuf::from(&work.config_dir);
    assert!(work_dir.ends_with(format!("profiles/{}", work.id)), "{work_dir:?}");
    assert!(!work.current);
    assert_eq!(
        std::fs::read_to_string(work_dir.join("settings.json")).unwrap(),
        "{\"theme\":\"dark\"}"
    );
    assert!(work_dir.join("skills/mine/SKILL.md").is_file());
    assert!(!work_dir.join(".credentials.json").exists());
}

#[laravel::test]
async fn a_blank_name_is_refused(app: Application) {
    let personal = profile("personal", true).await;

    app.put(format!("/profiles/{}", personal.id))
        .json(json!({ "name": "   " }))
        .await
        .assert_invalid(&["name"]);
}

/// The terminal acts for the desktop's one User: on a Served Loom, Users add Profiles in the browser.
#[laravel::test]
async fn a_profile_added_in_the_terminal_belongs_to_the_implicit_user(app: Application) {
    create!(User::factory() { name: "Ada" }).await.unwrap();

    app.command_args([
        "profile:add",
        "personal",
        "--dir",
        &folder("owned").display().to_string(),
    ])
    .await
    .assert_successful();

    let personal = Profile::first_where(Profile::name.eq("personal"))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(personal.user_id, User::find_implicit().await.unwrap().id);
}

#[laravel::test]
async fn a_config_dir_is_adopted_by_one_profile_only(app: Application) {
    let config_dir = folder("shared").display().to_string();

    app.command_args(["profile:add", "personal", "--dir", &config_dir])
        .await
        .assert_successful();
    app.command_args(["profile:add", "work", "--dir", &config_dir])
        .await
        .assert_failed()
        .assert_error_output_contains("already belongs to personal");
}

#[laravel::test]
async fn models_and_skills_follow_the_current_profile(app: Application) {
    let personal = profile("personal", true).await;
    let work = profile("work", false).await;
    let hub = app.resolve::<SessionHub>().await;
    let profile_skill = async |profile_id: i64, config_dir: &str| {
        eventually(&format!("Claude Code's Skills under {config_dir}"), async || {
            hub.info(Some(profile_id))
                .commands
                .iter()
                .any(|command| command.name == "profile" && command.description == config_dir)
                .then_some(())
        })
        .await
    };

    app.get("/").await.assert_ok();
    profile_skill(personal.id, "C:/profiles/personal").await;

    app.put("/current-profile")
        .json(json!({ "profile_id": work.id }))
        .await
        .assert_redirect();
    app.get("/").await.assert_ok();
    profile_skill(work.id, "C:/profiles/work").await;

    app.get("/")
        .await
        .assert_inertia()
        .equals("claude.commands.1.description", "C:/profiles/work");
}

/// Puts the database back as it was before Accounts became Profiles, with what a desktop had.
async fn database_from_before_the_rename() {
    database_from_before_ownership().await;

    let db = laravel::db::default_connection().unwrap();
    for sql in [
        "alter table profiles rename to accounts",
        "drop index profiles_name_unique",
        "drop index profiles_config_dir_unique",
        "create unique index accounts_name_unique on accounts (name)",
        "create unique index accounts_config_dir_unique on accounts (config_dir)",
        "drop index loom_sessions_profile_id_index",
        "alter table loom_sessions rename column profile_id to account_id",
        "create index loom_sessions_account_id_index on loom_sessions (account_id)",
        "drop index usage_samples_profile_id_index",
        "alter table usage_samples rename column profile_id to account_id",
        "create index usage_samples_account_id_index on usage_samples (account_id)",
        "delete from migrations where migration like '%rename_accounts_to_profiles'",
        "insert into accounts (id, name, config_dir, current, created_at, updated_at) values \
         (1, 'personal', 'C:/accounts/personal', 0, current_timestamp, current_timestamp), \
         (2, 'work', 'C:/accounts/work', 1, current_timestamp, current_timestamp)",
        "insert into loom_sessions (kind, title, cwd, claude_session_id, mcp_token, state, \
         permission_mode, account_id, created_at, updated_at) values ('chat', 'Under work', \
         'C:/somewhere', 'old', 'token', 'idle', 'default', 2, current_timestamp, current_timestamp)",
        "insert into usage_samples (window, percent, cost_usd, created_at, account_id) values \
         ('five_hour', 5.0, 1.0, current_timestamp, 1)",
    ] {
        db.query(sql).statement().await.unwrap();
    }
}

#[laravel::test]
async fn a_desktops_accounts_become_its_profiles(app: Application) {
    database_from_before_the_rename().await;

    app.command("migrate").await.assert_successful();

    let profiles = Profile::query().order_by(Profile::id.asc()).get().await.unwrap();
    let kept: Vec<_> = profiles
        .iter()
        .map(|profile| (profile.name.as_str(), profile.config_dir.as_str(), profile.current))
        .collect();
    assert_eq!(
        kept,
        [
            ("personal", "C:/accounts/personal", false),
            ("work", "C:/accounts/work", true)
        ]
    );
    let session = Session::first_where(Session::claude_session_id.eq("old"))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(session.profile_id, Some(2));
    assert_eq!(UsageSample::query().first().await.unwrap().unwrap().profile_id, Some(1));
    app.command("profile:path")
        .await
        .assert_successful()
        .assert_output_contains("C:/accounts/work");
}

#[laravel::test]
async fn accounts_are_gone_from_the_routes_and_the_commands(app: Application) {
    let personal = profile("personal", true).await;

    app.get("/accounts").await.assert_not_found();
    app.put("/current-account")
        .json(json!({ "account_id": personal.id }))
        .await
        .assert_not_found();
    app.command("account:path").await.assert_failed();
    app.command("account:list").await.assert_failed();
}

fn served() -> Application {
    app::testing::create_with([("LOOM_SERVED", "true".to_owned())])
}

async fn user(name: &str) -> User {
    create!(User::factory() { name: name, email: (format!("{}@example.com", name.to_lowercase())) })
        .await
        .unwrap()
}

async fn profile_of(user: &User, name: &str, current: bool) -> Profile {
    create!(Profile {
        user_id: user.id,
        name: name,
        config_dir: (format!("C:/profiles/{}/{name}", user.name)),
        current: current,
    })
    .await
    .unwrap()
}

#[laravel::test(app = served)]
async fn each_user_sees_only_their_own_profiles(app: Application) {
    let ada = user("Ada").await;
    let grace = user("Grace").await;
    profile_of(&ada, "personal", true).await;
    profile_of(&grace, "personal", true).await;
    profile_of(&grace, "work", false).await;

    app.get("/profiles")
        .acting_as(&ada)
        .await
        .assert_inertia()
        .component("Profiles/Index")
        .has_count("profiles", 1)
        .equals("profiles.0.config_dir", "C:/profiles/Ada/personal");

    app.get("/projects")
        .acting_as(&grace)
        .await
        .assert_inertia()
        .has_count("profiles", 2)
        .equals("profiles.0.name", "personal")
        .equals("profiles.0.current", true)
        .equals("profiles.1.name", "work")
        .has("usage")
        .has("login");

    app.get("/profiles")
        .acting_as(&grace)
        .await
        .assert_inertia()
        .has_count("profiles", 2)
        .equals("profiles.0.config_dir", "C:/profiles/Grace/personal")
        .equals("profiles.1.config_dir", "C:/profiles/Grace/work");
}

#[laravel::test(app = served)]
async fn switching_one_users_current_profile_leaves_the_others_alone(app: Application) {
    let ada = user("Ada").await;
    let grace = user("Grace").await;
    let ada_personal = profile_of(&ada, "personal", true).await;
    let ada_work = profile_of(&ada, "work", false).await;
    let grace_personal = profile_of(&grace, "personal", true).await;

    app.put("/current-profile")
        .acting_as(&ada)
        .json(json!({ "profile_id": ada_work.id }))
        .await
        .assert_redirect();

    let current = async |profile: &Profile| Profile::find_or_fail(profile.id).await.unwrap().current;
    assert!(!current(&ada_personal).await);
    assert!(current(&ada_work).await);
    assert!(current(&grace_personal).await, "Grace's Current Profile is hers alone");
}

#[laravel::test(app = served)]
async fn another_users_profile_is_not_found(app: Application) {
    let ada = user("Ada").await;
    let grace = user("Grace").await;
    profile_of(&ada, "personal", true).await;
    let theirs = profile_of(&grace, "personal", true).await;
    let path = format!("/profiles/{}", theirs.id);
    let login = format!("{path}/login");

    app.put(&path)
        .acting_as(&ada)
        .json(json!({ "name": "mine now" }))
        .await
        .assert_not_found();
    app.put("/current-profile")
        .acting_as(&ada)
        .json(json!({ "profile_id": theirs.id }))
        .await
        .assert_not_found();
    app.post(&login).acting_as(&ada).await.assert_not_found();
    app.put(&login)
        .acting_as(&ada)
        .json(json!({ "code": "abc" }))
        .await
        .assert_not_found();
    app.delete(&login).acting_as(&ada).await.assert_not_found();
    app.delete(&path).acting_as(&ada).await.assert_not_found();

    let kept = Profile::find_or_fail(theirs.id).await.unwrap();
    assert_eq!((kept.name.as_str(), kept.current), ("personal", true));
}

#[laravel::test(app = served)]
async fn a_session_runs_under_its_users_current_profile(app: Application) {
    let ada = user("Ada").await;
    let grace = user("Grace").await;
    profile_of(&grace, "personal", true).await;
    profile_of(&ada, "personal", false).await;
    let ada_work = profile_of(&ada, "work", true).await;

    app.post("/chats")
        .acting_as(&ada)
        .json(json!({ "prompt": "which profile" }))
        .await
        .assert_redirect();
    let chat = latest_session().await;

    assert_eq!(chat.profile_id, Some(ada_work.id));
    assert_eq!(reported_config(chat.id, 0).await, "config C:/profiles/Ada/work");
}

#[laravel::test(app = served)]
async fn two_users_may_each_name_a_profile_alike(app: Application) {
    let ada = user("Ada").await;
    let grace = user("Grace").await;
    let ada_work = profile_of(&ada, "work", true).await;
    profile_of(&grace, "personal", true).await;

    app.put(format!("/profiles/{}", ada_work.id))
        .acting_as(&ada)
        .json(json!({ "name": "personal" }))
        .await
        .assert_redirect();

    assert_eq!(Profile::find_or_fail(ada_work.id).await.unwrap().name, "personal");
}

#[laravel::test]
async fn the_terminal_drives_only_the_implicit_users_profiles(app: Application) {
    let ada = user("Ada").await;
    profile_of(&ada, "theirs", true).await;
    profile("personal", true).await;
    profile("work", false).await;

    app.command("profile:list")
        .await
        .assert_successful()
        .assert_output_contains("personal")
        .assert_output_missing("theirs");
    app.command("profile:use theirs").await.assert_failed();
    app.command("profile:use work").await.assert_successful();
    app.command("profile:path")
        .await
        .assert_successful()
        .assert_output_contains("C:/profiles/work");
    assert!(
        Profile::first_where(Profile::name.eq("theirs"))
            .await
            .unwrap()
            .unwrap()
            .current
    );
}

#[laravel::test(app = served)]
async fn a_user_adds_profiles_of_their_own_in_the_browser(app: Application) {
    let ada = user("Ada").await;
    let grace = user("Grace").await;

    app.post("/profiles")
        .acting_as(&ada)
        .json(json!({ "name": " work " }))
        .await
        .assert_redirect();
    app.post("/profiles")
        .acting_as(&ada)
        .json(json!({ "name": "personal" }))
        .await
        .assert_redirect();

    let work = Profile::named(ada.id, "work").await.unwrap().expect("work added");
    let personal = Profile::named(ada.id, "personal")
        .await
        .unwrap()
        .expect("personal added");
    assert!(work.current, "a User's first Profile is their Current Profile");
    assert!(!personal.current);
    let work_dir = std::path::PathBuf::from(&work.config_dir);
    assert!(work_dir.ends_with(format!("profiles/{}", work.id)), "{work_dir:?}");
    assert!(work_dir.is_dir());
    assert_ne!(work.config_dir, personal.config_dir);

    app.get("/profiles")
        .acting_as(&grace)
        .await
        .assert_inertia()
        .has_count("profiles", 0);
}

#[laravel::test(app = served)]
async fn a_profile_added_in_the_browser_needs_a_name_of_its_own(app: Application) {
    let ada = user("Ada").await;
    let grace = user("Grace").await;
    profile_of(&ada, "work", true).await;
    profile_of(&grace, "personal", true).await;

    app.post("/profiles")
        .acting_as(&ada)
        .json(json!({ "name": "work" }))
        .await
        .assert_invalid(&["name"]);
    app.post("/profiles")
        .acting_as(&ada)
        .json(json!({ "name": "  " }))
        .await
        .assert_invalid(&["name"]);
    app.post("/profiles")
        .acting_as(&ada)
        .json(json!({ "name": "personal" }))
        .await
        .assert_redirect();

    assert_eq!(Profile::of(ada.id).await.unwrap().len(), 2);
}

#[laravel::test(app = served)]
async fn a_served_user_without_a_profile_starts_no_session(app: Application) {
    let ada = user("Ada").await;

    app.post("/chats")
        .acting_as(&ada)
        .json(json!({ "prompt": "which profile" }))
        .await
        .assert_status(409)
        .assert_see("Add a Profile");

    assert_eq!(Session::query().count().await.unwrap(), 0);

    app.get("/projects")
        .acting_as(&ada)
        .await
        .assert_inertia()
        .has_count("profiles", 0)
        .equals("usage", serde_json::Value::Null)
        .equals("login", serde_json::Value::Null);
}
