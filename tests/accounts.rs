mod support;

use app::models::session::state;
use app::models::{Account, Session, UsageSample};
use app::sessions::SessionHub;
use laravel::model::create;
use laravel::testing::prelude::*;
use support::{eventually, latest_session, session_in_state, transcript};

async fn account(name: &str, current: bool) -> Account {
    create!(Account {
        name: name,
        config_dir: (format!("C:/accounts/{name}")),
        current: current,
    })
    .await
    .unwrap()
}

/// The fake Claude Code answers "which account" with the config dir it runs under.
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
async fn a_chat_runs_under_the_current_account(app: Application) {
    account("personal", false).await;
    let work = account("work", true).await;

    app.post("/chats")
        .json(json!({ "prompt": "which account" }))
        .await
        .assert_redirect();
    let chat = latest_session().await;

    assert_eq!(chat.account_id, Some(work.id));
    assert_eq!(reported_config(chat.id, 0).await, "config C:/accounts/work");

    app.get(format!("/sessions/{}", chat.id))
        .await
        .assert_inertia()
        .component("Sessions/Show")
        .equals("details.account", "work")
        .equals("details.branch", serde_json::Value::Null);
}

#[laravel::test]
async fn a_session_keeps_its_account_after_a_switch(app: Application) {
    let personal = account("personal", true).await;
    let work = account("work", false).await;

    app.post("/chats")
        .json(json!({ "prompt": "which account" }))
        .await
        .assert_redirect();
    let first = latest_session().await;
    session_in_state(first.id, state::IDLE).await;

    app.put("/current-account")
        .json(json!({ "account_id": work.id }))
        .await
        .assert_redirect();

    // A Session whose process was let go starts Claude Code afresh with its next message.
    app.resolve::<SessionHub>().await.stop_process(first.id);
    app.post(format!("/sessions/{}/messages", first.id))
        .json(json!({ "text": "which account" }))
        .await
        .assert_redirect();
    assert_eq!(reported_config(first.id, 1).await, "config C:/accounts/personal");

    app.post("/chats")
        .json(json!({ "prompt": "which account" }))
        .await
        .assert_redirect();
    let second = latest_session().await;

    assert_eq!(second.account_id, Some(work.id));
    assert_eq!(reported_config(second.id, 0).await, "config C:/accounts/work");
    assert!(!Account::find_or_fail(personal.id).await.unwrap().current);
}

#[laravel::test]
async fn an_account_can_be_renamed_but_not_to_a_name_in_use(app: Application) {
    let personal = account("personal", true).await;
    account("work", false).await;

    app.put(format!("/accounts/{}", personal.id))
        .json(json!({ "name": "private" }))
        .await
        .assert_redirect();
    assert_eq!(Account::find_or_fail(personal.id).await.unwrap().name, "private");

    app.put(format!("/accounts/{}", personal.id))
        .json(json!({ "name": "work" }))
        .await
        .assert_invalid(&["name"]);
}

#[laravel::test]
async fn an_account_is_removed_only_once_its_sessions_have_ended(app: Application) {
    let personal = account("personal", true).await;
    let work = account("work", false).await;
    let config_dir = std::env::temp_dir().join(format!("loom-test-account-{}", laravel::str::random(8)));
    std::fs::create_dir_all(&config_dir).unwrap();
    laravel::model::update!(Account::query().filter(Account::id.eq(personal.id)) {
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
    app.put("/current-account")
        .json(json!({ "account_id": work.id }))
        .await
        .assert_redirect();

    app.delete(format!("/accounts/{}", personal.id)).await.assert_redirect();
    assert!(Account::find(personal.id).await.unwrap().is_some());

    app.delete(format!("/sessions/{}", chat.id)).await.assert_redirect();
    app.delete(format!("/accounts/{}", personal.id)).await.assert_redirect();

    assert!(Account::find(personal.id).await.unwrap().is_none());
    assert!(config_dir.is_dir(), "Loom never deletes a config dir");
}

#[laravel::test]
async fn the_current_account_is_not_removed_while_others_remain(app: Application) {
    let personal = account("personal", true).await;
    account("work", false).await;

    app.delete(format!("/accounts/{}", personal.id)).await.assert_redirect();

    assert!(Account::find(personal.id).await.unwrap().is_some());
}

fn folder(name: &str) -> std::path::PathBuf {
    let path = std::env::temp_dir().join(format!("loom-test-{name}-{}", laravel::str::random(8)));
    std::fs::create_dir_all(&path).unwrap();
    path
}

async fn session_from_before_accounts(claude_session_id: &str) -> Session {
    create!(Session {
        kind: "chat",
        title: "Before Accounts",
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
    let held = session_from_before_accounts("held-here").await;
    let elsewhere = session_from_before_accounts("held-elsewhere").await;
    create!(UsageSample {
        window: "five_hour",
        percent: 5.0,
        cost_usd: 1.0,
        created_at: laravel::now(),
    })
    .await
    .unwrap();

    app.command_args(["account:add", "personal", "--dir", &config_dir.display().to_string()])
        .await
        .assert_successful();

    let personal = Account::first_where(Account::name.eq("personal"))
        .await
        .unwrap()
        .unwrap();
    assert!(personal.current, "the first Account becomes the Current Account");
    assert_eq!(std::path::PathBuf::from(&personal.config_dir), config_dir);
    assert_eq!(
        Session::find_or_fail(held.id).await.unwrap().account_id,
        Some(personal.id)
    );
    assert_eq!(Session::find_or_fail(elsewhere.id).await.unwrap().account_id, None);
    assert_eq!(
        UsageSample::query().first().await.unwrap().unwrap().account_id,
        Some(personal.id)
    );
}

#[laravel::test]
async fn the_terminal_asks_for_the_current_accounts_config_dir(app: Application) {
    account("personal", true).await;
    account("work", false).await;

    app.command("account:path")
        .await
        .assert_successful()
        .assert_output_contains("C:/accounts/personal");

    app.command("account:use work").await.assert_successful();

    app.command("account:path")
        .await
        .assert_successful()
        .assert_output_contains("C:/accounts/work");
    app.command("account:path personal")
        .await
        .assert_successful()
        .assert_output_contains("C:/accounts/personal");
}

#[laravel::test]
async fn a_new_account_gets_a_config_dir_of_its_own_with_another_accounts_setup(app: Application) {
    let personal_dir = folder("personal");
    std::fs::write(personal_dir.join("settings.json"), "{\"theme\":\"dark\"}").unwrap();
    std::fs::write(personal_dir.join(".credentials.json"), "secret").unwrap();
    std::fs::create_dir_all(personal_dir.join("skills/mine")).unwrap();
    std::fs::write(personal_dir.join("skills/mine/SKILL.md"), "# Mine").unwrap();
    app.command_args(["account:add", "personal", "--dir", &personal_dir.display().to_string()])
        .await
        .assert_successful();

    app.command("account:add work --from personal")
        .expects_confirmation("Start Claude Code to log in to work now?", false)
        .await
        .assert_successful();

    let work = Account::first_where(Account::name.eq("work")).await.unwrap().unwrap();
    let work_dir = std::path::PathBuf::from(&work.config_dir);
    assert!(work_dir.ends_with(format!("accounts/{}", work.id)), "{work_dir:?}");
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
    let personal = account("personal", true).await;

    app.put(format!("/accounts/{}", personal.id))
        .json(json!({ "name": "   " }))
        .await
        .assert_invalid(&["name"]);
}

#[laravel::test]
async fn a_config_dir_is_adopted_by_one_account_only(app: Application) {
    let config_dir = folder("shared").display().to_string();

    app.command_args(["account:add", "personal", "--dir", &config_dir])
        .await
        .assert_successful();
    app.command_args(["account:add", "work", "--dir", &config_dir])
        .await
        .assert_failed()
        .assert_error_output_contains("already belongs to personal");
}

#[laravel::test]
async fn models_and_skills_follow_the_current_account(app: Application) {
    let personal = account("personal", true).await;
    let work = account("work", false).await;
    let hub = app.resolve::<SessionHub>().await;
    let account_skill = async |account_id: i64, config_dir: &str| {
        eventually(&format!("Claude Code's Skills under {config_dir}"), async || {
            hub.info(Some(account_id))
                .commands
                .iter()
                .any(|command| command.name == "account" && command.description == config_dir)
                .then_some(())
        })
        .await
    };

    app.get("/").await.assert_ok();
    account_skill(personal.id, "C:/accounts/personal").await;

    app.put("/current-account")
        .json(json!({ "account_id": work.id }))
        .await
        .assert_redirect();
    app.get("/").await.assert_ok();
    account_skill(work.id, "C:/accounts/work").await;

    app.get("/")
        .await
        .assert_inertia()
        .equals("claude.commands.1.description", "C:/accounts/work");
}
