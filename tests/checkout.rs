mod support;

use std::path::{Path, PathBuf};

use app::factory::checkout;
use app::factory::github::Identity;
use app::models::{Project, Session};
use laravel::model::create;
use laravel::testing::prelude::*;
use serde_json::Value;
use support::{git, push_from_elsewhere, repository_with_remote, transcript};

/// A git Project whose `main` tracks a bare `origin` beside it.
async fn project_with_remote(name: &str) -> (Project, PathBuf, PathBuf) {
    let (work, remote) = repository_with_remote(name);
    let project = create!(Project {
        name: "project",
        path: (work.display().to_string()),
    })
    .await
    .unwrap();

    (project, work, remote)
}

fn subjects(checkout: &Path, branch: &str) -> String {
    git(checkout, &["log", "--format=%s", branch])
}

#[laravel::test]
async fn a_fast_forward_moves_the_checked_out_base_branch_and_keeps_unrelated_edits(_app: Application) {
    let (project, work, remote) = project_with_remote("ff-on-base").await;
    push_from_elsewhere(&remote, "elsewhere.txt", "theirs\n");
    std::fs::write(work.join("README.md"), "# Mine, not committed\n").unwrap();

    assert_eq!(checkout::fast_forward(&project, &Identity::Machine, "main").await, None);

    assert_eq!(subjects(&work, "main"), "Elsewhere\nfirst");
    assert_eq!(std::fs::read_to_string(work.join("elsewhere.txt")).unwrap(), "theirs\n");
    assert_eq!(
        std::fs::read_to_string(work.join("README.md")).unwrap(),
        "# Mine, not committed\n"
    );
}

#[laravel::test]
async fn on_another_branch_only_the_base_branch_moves(_app: Application) {
    let (project, work, remote) = project_with_remote("ff-off-base").await;
    git(&work, &["checkout", "-q", "-b", "feature"]);
    std::fs::write(work.join("feature.txt"), "mine\n").unwrap();
    git(&work, &["add", "-A"]);
    git(&work, &["commit", "-q", "-m", "Feature"]);
    push_from_elsewhere(&remote, "elsewhere.txt", "theirs\n");

    assert_eq!(checkout::fast_forward(&project, &Identity::Machine, "main").await, None);

    assert_eq!(git(&work, &["rev-parse", "main"]), git(&remote, &["rev-parse", "main"]));
    assert_eq!(git(&work, &["branch", "--show-current"]), "feature");
    assert_eq!(subjects(&work, "HEAD"), "Feature\nfirst");
    assert!(!work.join("elsewhere.txt").exists());
}

#[laravel::test]
async fn uncommitted_edits_to_a_file_the_new_commits_change_leave_the_checkout_alone(_app: Application) {
    let (project, work, remote) = project_with_remote("ff-dirty").await;
    push_from_elsewhere(&remote, "README.md", "# Theirs\n");
    std::fs::write(work.join("README.md"), "# Mine\n").unwrap();

    let failed = checkout::fast_forward(&project, &Identity::Machine, "main")
        .await
        .unwrap();

    assert!(failed.contains("uncommitted changes"), "{failed}");
    assert_eq!(subjects(&work, "main"), "first");
    assert_eq!(std::fs::read_to_string(work.join("README.md")).unwrap(), "# Mine\n");
}

#[laravel::test]
async fn a_base_branch_with_commits_of_its_own_is_left_alone(_app: Application) {
    let (project, work, remote) = project_with_remote("ff-diverged").await;
    std::fs::write(work.join("mine.txt"), "mine\n").unwrap();
    git(&work, &["add", "-A"]);
    git(&work, &["commit", "-q", "-m", "Mine"]);
    push_from_elsewhere(&remote, "elsewhere.txt", "theirs\n");

    let failed = checkout::fast_forward(&project, &Identity::Machine, "main")
        .await
        .unwrap();

    assert!(failed.contains("commits of its own"), "{failed}");
    assert_eq!(subjects(&work, "main"), "Mine\nfirst");
}

#[laravel::test]
async fn the_project_page_shows_how_far_behind_the_checkout_is_and_pulls_it_level(app: Application) {
    let (project, work, remote) = project_with_remote("standing").await;
    push_from_elsewhere(&remote, "elsewhere.txt", "theirs\n");

    let page = app.get(format!("/projects/{}", project.id)).await.assert_inertia();
    page.missing("checkout").deferred("default", &["checkout"]);
    page.load_deferred_props()
        .await
        .equals("checkout.vcs", "git")
        .equals("checkout.branch", "main")
        .equals("checkout.upstream", "origin/main")
        .equals("checkout.behind", 1)
        .equals("checkout.ahead", 0)
        .equals("checkout.error", Value::Null);

    app.post(format!("/projects/{}/pulls", project.id))
        .await
        .assert_redirect();

    assert_eq!(subjects(&work, "main"), "Elsewhere\nfirst");
    app.get(format!("/projects/{}", project.id))
        .await
        .assert_inertia()
        .load_deferred_props()
        .await
        .equals("checkout.behind", 0);
}

#[laravel::test]
async fn what_the_page_saw_while_loom_changed_the_checkout_is_forgotten_once_it_is_done(app: Application) {
    let (project, work, remote) = project_with_remote("standing-while-changing").await;
    push_from_elsewhere(&remote, "elsewhere.txt", "theirs\n");
    let look = async || {
        app.get(format!("/projects/{}", project.id))
            .await
            .assert_inertia()
            .load_deferred_props()
            .await
    };

    let changing = checkout::changing(&project.path);
    look().await.equals("checkout.behind", 1);
    git(&work, &["pull", "-q", "--ff-only"]);
    drop(changing);

    look().await.equals("checkout.behind", 0);
}

#[laravel::test]
async fn conflicts_from_the_projects_pull_go_to_a_new_chat(app: Application) {
    let (project, work, remote) = project_with_remote("pull-conflict").await;
    std::fs::write(work.join("README.md"), "# Mine\n").unwrap();
    git(&work, &["commit", "-q", "-am", "Mine"]);
    push_from_elsewhere(&remote, "README.md", "# Theirs\n");

    let response = app.post(format!("/projects/{}/pulls", project.id)).await;

    let resolver = Session::query()
        .order_by(Session::id.desc())
        .first()
        .await
        .unwrap()
        .expect("a Chat that resolves the conflicts");
    response.assert_redirect_to(format!("/sessions/{}", resolver.id));
    assert_eq!(resolver.title, "Resolve the conflicts in README.md");
    assert_eq!(resolver.project_id, Some(project.id));
    let asked = support::eventually("the Chat to be asked to resolve the conflicts", async || {
        transcript(resolver.id)
            .await
            .into_iter()
            .filter(|event| event.kind == "user")
            .find_map(|event| event.data["text"].as_str().map(str::to_owned))
    })
    .await;
    assert!(asked.contains("conflicts in: README.md"), "{asked}");
    assert!(asked.contains("git rebase --continue"), "{asked}");
}

#[laravel::test]
async fn an_svn_working_copy_counts_the_paths_out_of_date_and_pulls_by_updating(app: Application) {
    let folder = support::plain_folder("svn-standing");
    std::fs::write(
        folder.join(".svn/fake-status"),
        "        *        6   src\\main.c\n        *        6   notes.txt\nStatus against revision:      8\n",
    )
    .unwrap();
    let project = create!(Project {
        name: "svn",
        path: (folder.display().to_string()),
    })
    .await
    .unwrap();

    app.get(format!("/projects/{}", project.id))
        .await
        .assert_inertia()
        .load_deferred_props()
        .await
        .equals("checkout.vcs", "svn")
        .equals("checkout.branch", "^/trunk")
        .equals("checkout.behind", 2);

    std::fs::write(folder.join(".svn/fake-status"), "").unwrap();
    app.post(format!("/projects/{}/pulls", project.id))
        .await
        .assert_redirect();

    let log = std::fs::read_to_string(folder.join(".svn/fake-log")).unwrap();
    assert!(log.contains(r#""command":"update""#), "{log}");
}

#[laravel::test]
async fn a_folder_project_has_no_checkout_to_pull(app: Application) {
    let folder = support::plain_folder("folder-no-pull");
    std::fs::remove_dir_all(folder.join(".svn")).unwrap();
    let project = create!(Project {
        name: "folder",
        path: (folder.display().to_string()),
        git_dir: (folder.join(".loom-git").display().to_string()),
    })
    .await
    .unwrap();

    app.get(format!("/projects/{}", project.id))
        .await
        .assert_inertia()
        .load_deferred_props()
        .await
        .equals("checkout", Value::Null);

    app.post(format!("/projects/{}/pulls", project.id))
        .await
        .assert_redirect();
    assert_eq!(Session::query().count().await.unwrap(), 0);
}

#[laravel::test]
async fn a_user_without_a_token_fetches_nothing_under_the_servers_own_login(_app: Application) {
    let (project, work, remote) = project_with_remote("ff-without-token").await;
    push_from_elsewhere(&remote, "elsewhere.txt", "theirs\n");

    let left = checkout::fast_forward(&project, &Identity::Missing, "main").await;

    assert!(left.is_some_and(|why| why.contains("GitHub token")));
    assert_eq!(subjects(&work, "main"), "first");
    assert_ne!(
        git(&work, &["rev-parse", "origin/main"]),
        git(&remote, &["rev-parse", "main"])
    );
}

fn served() -> Application {
    app::testing::create_with([("LOOM_SERVED", "true".to_owned())])
}

#[laravel::test(app = served)]
async fn a_served_user_without_a_token_neither_fetches_nor_pulls_a_project(app: Application) {
    let ada = create!(app::models::User::factory() { name: "Ada" }).await.unwrap();
    let (project, work, remote) = project_with_remote("pull-without-token").await;
    push_from_elsewhere(&remote, "elsewhere.txt", "theirs\n");

    let page = app
        .get(format!("/projects/{}", project.id))
        .acting_as(&ada)
        .await
        .assert_inertia();
    let error = page.load_deferred_props().await.prop("checkout.error").cloned();
    assert!(
        error
            .as_ref()
            .and_then(Value::as_str)
            .is_some_and(|error| error.contains("GitHub token")),
        "{error:?}"
    );

    app.post(format!("/projects/{}/pulls", project.id))
        .acting_as(&ada)
        .await;

    assert_eq!(subjects(&work, "main"), "first");
}
