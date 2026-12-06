mod support;

use std::path::Path;

use app::models::session::{kind, state};
use app::models::{Draft, Effort, Map, Profile, Project, Release, Retro, Session, Triage, User, WaitingPoint};
use app::sessions::SessionHub;
use laravel::model::create;
use laravel::testing::prelude::*;
use support::{database_from_before_ownership, eventually, git, repository};

fn served() -> Application {
    app::testing::create_with([("LOOM_SERVED", "true".to_owned())])
}

async fn ada() -> User {
    create!(User::factory() { name: "Ada", email: "ada@example.com" })
        .await
        .unwrap()
}

async fn register_as(app: &Application, user: &User, path: &Path) -> Project {
    app.post("/projects")
        .acting_as(user)
        .json(json!({ "path": path.display().to_string() }))
        .await
        .assert_redirect();

    Project::query()
        .order_by(Project::id.desc())
        .first()
        .await
        .unwrap()
        .expect("a Project")
}

async fn session_of_kind(session_kind: &str) -> Session {
    eventually(&format!("the {session_kind} Session"), async || {
        Session::first_where(Session::kind.eq(session_kind)).await.unwrap()
    })
    .await
}

#[laravel::test(app = served)]
async fn work_a_served_user_starts_is_theirs_with_its_sessions(app: Application) {
    let ada = support::with_profile(ada().await).await;
    // A Triage reads its Issue with the User's own token.
    app.put("/settings/github-token")
        .acting_as(&ada)
        .form([("github_token", "ghp_ada")])
        .await
        .assert_valid(&["github_token"]);
    let ada = User::find_or_fail(ada.id).await.unwrap();
    let path = repository("ownership");
    git(
        &path,
        &["remote", "add", "origin", "https://github.com/acme/widgets.git"],
    );
    std::fs::write(
        path.join(".git/fake-github.json"),
        json!({
            "issues": [{
                "number": 1, "title": "It crashes", "body": "", "labels": [], "comments": [], "state": "open",
            }],
            "labels": [],
        })
        .to_string(),
    )
    .unwrap();
    let project = register_as(&app, &ada, &path).await;

    app.post("/chats")
        .acting_as(&ada)
        .json(json!({ "prompt": "Hello", "project_id": project.id }))
        .await
        .assert_redirect();
    app.post(format!("/projects/{}/efforts", project.id))
        .acting_as(&ada)
        .json(json!({ "title": "Add a greeting", "idea": "Say hello.", "route": "full" }))
        .await
        .assert_redirect();
    app.post(format!("/projects/{}/maps", project.id))
        .acting_as(&ada)
        .json(json!({ "title": "Plugin system", "idea": "Let users extend Loom." }))
        .await
        .assert_redirect();
    app.post(format!("/projects/{}/triages", project.id))
        .acting_as(&ada)
        .json(json!({ "issue": 1 }))
        .await
        .assert_redirect();

    let effort = Effort::query().first().await.unwrap().expect("an Effort");
    app.post(format!("/efforts/{}/retros", effort.id))
        .acting_as(&ada)
        .await
        .assert_redirect();

    let map = Map::query().first().await.unwrap().expect("a Map");
    let triage = Triage::query().first().await.unwrap().expect("a Triage");
    let retro = Retro::query().first().await.unwrap().expect("a Retro");
    assert_eq!(
        [effort.user_id, map.user_id, triage.user_id, retro.user_id],
        [ada.id; 4]
    );

    for session_kind in [kind::CHAT, kind::GRILL, kind::CHART, kind::TRIAGE, kind::RETRO] {
        assert_eq!(
            session_of_kind(session_kind).await.user_id,
            ada.id,
            "the {session_kind} Session"
        );
    }
}

#[laravel::test]
async fn a_desktops_work_and_current_profile_become_the_implicit_users(app: Application) {
    let ada = ada().await;
    let project = create!(Project {
        name: "widgets",
        path: "C:/widgets"
    })
    .await
    .unwrap();
    create!(Profile {
        user_id: ada.id,
        name: "personal",
        config_dir: "C:/personal",
        current: false
    })
    .await
    .unwrap();
    create!(Profile {
        user_id: ada.id,
        name: "work",
        config_dir: "C:/work",
        current: true
    })
    .await
    .unwrap();
    let effort = create!(Effort {
        user_id: ada.id,
        project_id: project.id,
        title: "Greeting",
        idea: "",
        slug: "greeting",
        branch: "loom/greeting",
        worktree_path: "",
        stage: "grill",
    })
    .await
    .unwrap();
    let session = create!(Session {
        user_id: ada.id,
        project_id: project.id,
        effort_id: effort.id,
        kind: kind::GRILL,
        title: "Grill",
        cwd: "C:/widgets",
        claude_session_id: "old",
        mcp_token: "token",
        state: "idle",
        permission_mode: "default",
    })
    .await
    .unwrap();
    create!(Map {
        user_id: ada.id,
        project_id: project.id,
        title: "Plugins",
        idea: "",
        slug: "plugins",
        branch: "loom/map-plugins",
        worktree_path: "",
        state: "charting",
        fog: (json!([])),
        out_of_scope: (json!([])),
    })
    .await
    .unwrap();
    create!(Triage {
        user_id: ada.id,
        project_id: project.id,
        issue_number: 1,
        title: "It crashes",
        branch: "loom/triage-1",
        worktree_path: "",
        forked_from: "abc",
        state: "running",
    })
    .await
    .unwrap();
    create!(Retro {
        user_id: ada.id,
        effort_id: effort.id,
        session_id: session.id
    })
    .await
    .unwrap();
    create!(Release {
        user_id: ada.id,
        project_id: project.id,
        state: "draft",
        version: "0.2.0",
        bump: "minor",
        notes: "",
    })
    .await
    .unwrap();

    database_from_before_ownership().await;
    app.command("migrate").await.assert_successful();

    let implicit = User::find_implicit().await.unwrap().id;
    let owners = [
        Profile::query()
            .get()
            .await
            .unwrap()
            .iter()
            .map(|row| row.user_id)
            .collect::<Vec<_>>(),
        Session::query()
            .get()
            .await
            .unwrap()
            .iter()
            .map(|row| row.user_id)
            .collect(),
        Effort::query()
            .get()
            .await
            .unwrap()
            .iter()
            .map(|row| row.user_id)
            .collect(),
        Map::query()
            .get()
            .await
            .unwrap()
            .iter()
            .map(|row| row.user_id)
            .collect(),
        Triage::query()
            .get()
            .await
            .unwrap()
            .iter()
            .map(|row| row.user_id)
            .collect(),
        Retro::query()
            .get()
            .await
            .unwrap()
            .iter()
            .map(|row| row.user_id)
            .collect(),
        Release::query()
            .get()
            .await
            .unwrap()
            .iter()
            .map(|row| row.user_id)
            .collect(),
    ];
    assert_eq!(
        owners,
        [
            vec![implicit, implicit],
            vec![implicit],
            vec![implicit],
            vec![implicit],
            vec![implicit],
            vec![implicit],
            vec![implicit]
        ]
    );
    assert_eq!(
        Profile::find_current(implicit)
            .await
            .unwrap()
            .map(|profile| profile.name),
        Some("work".to_owned())
    );
    app.command("profile:path")
        .await
        .assert_successful()
        .assert_output_contains("C:/work");
}

async fn user(name: &str) -> User {
    support::with_profile(
        create!(User::factory() { name: name, email: (format!("{}@example.com", name.to_lowercase())) })
            .await
            .unwrap(),
    )
    .await
}

async fn widgets() -> Project {
    create!(Project {
        name: "widgets",
        path: "C:/widgets"
    })
    .await
    .unwrap()
}

async fn effort_of(user: &User, project: &Project, title: &str) -> Effort {
    create!(Effort {
        user_id: user.id,
        project_id: project.id,
        title: title,
        idea: "",
        slug: "work",
        branch: "loom/work",
        worktree_path: "",
        stage: "grill",
    })
    .await
    .unwrap()
}

async fn session_of(user: &User, project: &Project, effort: Option<&Effort>, session_state: &str) -> Session {
    create!(Session {
        user_id: user.id,
        project_id: project.id,
        effort_id: (effort.map(|effort| effort.id)),
        kind: (if effort.is_some() { kind::GRILL } else { kind::CHAT }),
        title: "Work",
        cwd: "C:/widgets",
        claude_session_id: (laravel::str::uuid().to_string()),
        mcp_token: (laravel::str::random(16)),
        state: session_state,
        permission_mode: "default",
    })
    .await
    .unwrap()
}

#[laravel::test(app = served)]
async fn needs_you_counts_only_the_users_own_sessions_waiting_points_and_drafts(app: Application) {
    let ada = user("Ada").await;
    let grace = user("Grace").await;
    let project = widgets().await;
    session_of(&ada, &project, None, state::INTERRUPTED).await;
    let effort = effort_of(&grace, &project, "Grace's effort").await;
    let asking = session_of(&grace, &project, Some(&effort), state::NEEDS_YOU).await;
    create!(WaitingPoint {
        session_id: asking.id,
        kind: "permission",
        status: "pending",
        payload: (json!({})),
    })
    .await
    .unwrap();
    let drafting = session_of(&grace, &project, Some(&effort), state::IDLE).await;
    create!(Draft {
        effort_id: effort.id,
        session_id: drafting.id,
        kind: "spec",
        status: "pending",
        payload: (json!({ "title": "Greeting", "body": "Say hello." })),
    })
    .await
    .unwrap();

    app.get("/projects")
        .acting_as(&ada)
        .await
        .assert_inertia()
        .equals("sidebar.needs_you", 1);
    app.get("/projects")
        .acting_as(&grace)
        .await
        .assert_inertia()
        .equals("sidebar.needs_you", 2);
}

#[laravel::test(app = served)]
async fn live_updates_carry_a_users_work_to_them_alone_and_shared_changes_to_every_user(app: Application) {
    let ada = user("Ada").await;
    let grace = user("Grace").await;
    let project = widgets().await;
    let effort = effort_of(&grace, &project, "Grace's effort").await;
    let mut changes = app.resolve::<SessionHub>().await.subscribe_to_changes();

    app.delete(format!("/efforts/{}/error", effort.id))
        .acting_as(&grace)
        .await
        .assert_redirect();

    let mut announced = Vec::new();
    while let Ok(change) = changes.try_recv() {
        announced.push(change);
    }
    let effort_change = announced
        .iter()
        .find(|change| change.topic == "efforts" && change.id == effort.id)
        .expect("the Effort announced as changed");
    let project_change = announced
        .iter()
        .find(|change| change.topic == "projects" && change.id == project.id)
        .expect("the Project announced as changed");

    assert!(effort_change.is_for(grace.id));
    assert!(!effort_change.is_for(ada.id));
    assert!(project_change.is_for(grace.id));
    assert!(project_change.is_for(ada.id));
}
