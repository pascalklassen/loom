mod support;

use std::path::{Path, PathBuf};

use app::models::effort::stage;
use app::models::release::state;
use app::models::{Effort, GateRun, Project, Release, User};
use laravel::model::{create, update};
use laravel::testing::prelude::*;
use serde_json::Value;
use support::{eventually, git, repository};

const CARGO_TOML: &str = "[package]\nname = \"widget\"\nversion = \"0.1.0\"\nedition = \"2024\"\n";
const CARGO_LOCK: &str = "version = 4\n\n[[package]]\nname = \"widget\"\nversion = \"0.1.0\"\n";

/// A Project on GitHub, with a Cargo package at 0.1.0. Its pushes land in a bare repository
/// beside it, which is returned; fetching from GitHub fails at once, without the network.
async fn github_project(app: &Application, name: &str, loom_files: &[(&str, &str)]) -> (Project, PathBuf) {
    registered(app, name, loom_files, true).await
}

/// A Project whose `origin` is a bare repository beside it, so it isn't on GitHub.
async fn versioned_project(app: &Application, name: &str, loom_files: &[(&str, &str)]) -> (Project, PathBuf) {
    registered(app, name, loom_files, false).await
}

async fn registered(app: &Application, name: &str, loom_files: &[(&str, &str)], on_github: bool) -> (Project, PathBuf) {
    let (path, origin) = package_repository(name, loom_files, on_github);

    app.post("/projects")
        .json(json!({ "path": path.display().to_string() }))
        .await
        .assert_redirect();

    (latest_project().await, origin)
}

/// A repository with a Cargo package at 0.1.0 pushed to its `origin`, and the bare repository its
/// pushes land in.
fn package_repository(name: &str, loom_files: &[(&str, &str)], on_github: bool) -> (PathBuf, PathBuf) {
    let path = repository(name);
    let origin = path.with_extension("origin.git");

    git(
        &path,
        &["init", "-q", "--bare", "-b", "main", &origin.display().to_string()],
    );
    std::fs::write(path.join("Cargo.toml"), CARGO_TOML).unwrap();
    std::fs::write(path.join("Cargo.lock"), CARGO_LOCK).unwrap();

    for (file, contents) in loom_files {
        let file = path.join(".loom").join(file);
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(file, contents).unwrap();
    }

    git(&path, &["add", "-A"]);
    git(&path, &["commit", "-q", "-m", "a package"]);
    if on_github {
        let github = "git@github.com:acme/widget.git";
        git(&path, &["remote", "add", "origin", github]);
        git(
            &path,
            &["config", &format!("url.{}.pushInsteadOf", origin.display()), github],
        );
        git(&path, &["config", "core.sshCommand", "false"]);
    } else {
        git(&path, &["remote", "add", "origin", &origin.display().to_string()]);
    }
    git(&path, &["push", "-q", "origin", "main", "main:stable"]);

    (path, origin)
}

async fn latest_project() -> Project {
    Project::query()
        .order_by(Project::id.desc())
        .first()
        .await
        .unwrap()
        .expect("a Project")
}

/// An Effort that has already merged, as far as a Release is concerned.
async fn merged_effort(project: &Project, title: &str, bump: Option<&str>) -> Effort {
    create!(Effort {
        user_id: (User::find_implicit().await.unwrap().id),
        project_id: project.id,
        title: title,
        idea: "",
        slug: title.to_lowercase().replace(' ', "-"),
        branch: format!("loom/{title}"),
        worktree_path: "",
        stage: stage::DONE,
        bump: bump.map(str::to_owned),
    })
    .await
    .unwrap()
}

async fn cut_release(app: &Application, project: &Project, body: Value) -> Release {
    app.post(format!("/projects/{}/releases", project.id))
        .json(body)
        .await
        .assert_redirect();

    Release::query()
        .filter(Release::project_id.eq(project.id))
        .order_by(Release::id.desc())
        .first()
        .await
        .unwrap()
        .expect("a Release")
}

async fn release_in_state(release_id: i64, wanted: &str) -> Release {
    eventually(&format!("the Release to be {wanted}"), async || {
        Release::find(release_id)
            .await
            .unwrap()
            .filter(|release| release.state == wanted && release.busy.is_none())
    })
    .await
}

/// A tagged Release as far as Loom goes without GitHub: `gh` isn't faked, so publishing the
/// Release on GitHub, the last step, fails.
async fn tagged_release(release_id: i64) -> Release {
    let release = eventually("the Release to settle", async || {
        Release::find(release_id).await.unwrap().filter(|release| {
            release.busy.is_none() && [state::PUBLISHED, state::FAILED].contains(&release.state.as_str())
        })
    })
    .await;

    assert!(release.tagged, "{:?}", release.error);

    release
}

fn node_check(condition: &str) -> String {
    format!("when: release\nrun: 'node -e \"process.exit({condition} ? 0 : 1)\"'\n")
}

fn slashes(path: &Path) -> String {
    path.display().to_string().replace('\\', "/")
}

#[laravel::test]
async fn a_release_takes_the_largest_bump_of_its_efforts_and_is_tagged_on_the_release_branch(app: Application) {
    let (project, origin) = github_project(
        &app,
        "release",
        &[
            (
                "config.yaml",
                "versioning:\n  release_branch: stable\n  changelog: CHANGELOG.md\n  files:\n    - path: Cargo.toml\n      kind: cargo\n",
            ),
            (
                "gates/version.yaml",
                &node_check("process.env.LOOM_VERSION === ''0.2.0'' && process.env.LOOM_BUMP === ''minor''"),
            ),
        ],
    )
    .await;
    git(&PathBuf::from(&project.path), &["tag", "v0.1.0"]);
    git(&PathBuf::from(&project.path), &["push", "-q", "origin", "v0.1.0"]);

    let features = merged_effort(&project, "Add greetings", Some("minor")).await;
    merged_effort(&project, "Fix a typo", Some("patch")).await;
    merged_effort(&project, "Write docs", Some("none")).await;
    merged_effort(&project, "Older work", None).await;
    let unmerged = create!(Effort {
        user_id: (User::find_implicit().await.unwrap().id),
        project_id: project.id,
        title: "Still in review",
        idea: "",
        slug: "still",
        branch: "loom/still",
        worktree_path: "",
        stage: stage::REVIEW,
        bump: Some("major".to_owned()),
    })
    .await
    .unwrap();

    app.get(format!("/projects/{}", project.id))
        .await
        .assert_inertia()
        .equals("releases.next.current", "0.1.0")
        .equals("releases.next.version", "0.2.0")
        .equals("releases.next.bump", "minor")
        .has_count("releases.next.efforts", 4)
        .equals("releases.next.efforts.3.unbumped", true);

    let release = cut_release(&app, &project, json!({})).await;

    assert_eq!(release.state, state::DRAFT);
    assert_eq!(release.version, "0.2.0");
    let features_at = release.notes.find("Add greetings").unwrap();
    let fixes_at = release.notes.find("Fix a typo").unwrap();
    let other_at = release.notes.find("Write docs").unwrap();
    assert!(
        release.notes.find("### Features").unwrap() < features_at,
        "{}",
        release.notes
    );
    assert!(features_at < release.notes.find("### Fixes").unwrap());
    assert!(fixes_at < release.notes.find("### Other").unwrap() && other_at > fixes_at);
    assert!(release.notes.contains("Older work"));
    assert!(!release.notes.contains("Still in review"));

    app.put(format!("/releases/{}", release.id))
        .json(json!({ "notes": "Greetings, and a typo fixed." }))
        .await
        .assert_redirect();

    app.post(format!("/releases/{}/approval", release.id))
        .await
        .assert_redirect();
    let release = tagged_release(release.id).await;

    assert_eq!(release.tag.as_deref(), Some("v0.2.0"));

    let manifest = git(&origin, &["show", "main:Cargo.toml"]);
    assert!(manifest.contains("version = \"0.2.0\""), "{manifest}");
    assert!(git(&origin, &["show", "main:Cargo.lock"]).contains("version = \"0.2.0\""));
    let changelog = git(&origin, &["show", "main:CHANGELOG.md"]);
    assert!(
        changelog.contains("## v0.2.0") && changelog.contains("Greetings, and a typo fixed."),
        "{changelog}"
    );

    let main = git(&origin, &["rev-parse", "main"]);
    assert_eq!(
        git(&origin, &["rev-parse", "stable"]),
        main,
        "the Release branch was fast-forwarded"
    );
    assert_eq!(git(&origin, &["rev-parse", "v0.2.0^{commit}"]), main);

    let run = GateRun::first_where(GateRun::release_id.eq(release.id))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(run.status, "passed", "{}", run.output);

    assert_eq!(
        Effort::find_or_fail(features.id).await.unwrap().release_id,
        Some(release.id)
    );
    assert_eq!(Effort::find_or_fail(unmerged.id).await.unwrap().release_id, None);

    app.get(format!("/projects/{}", project.id))
        .await
        .assert_inertia()
        .equals("releases.unavailable", Value::Null)
        .equals("releases.history.0.version", "0.2.0");
}

#[laravel::test]
async fn an_effort_without_a_spec_counts_its_bump_and_its_summary_stands_in_the_release_notes(app: Application) {
    let (project, _) = github_project(
        &app,
        "quick-release",
        &[("config.yaml", "versioning:\n  scheme: semver\n")],
    )
    .await;
    git(&PathBuf::from(&project.path), &["tag", "v0.1.0"]);

    let quick = create!(Effort {
        user_id: (User::find_implicit().await.unwrap().id),
        project_id: project.id,
        title: "Greeting",
        idea: "",
        slug: "greeting",
        branch: "loom/greeting",
        worktree_path: "",
        route: "quick",
        stage: stage::DONE,
        summary: "Greets the user by name\non the start page.\n\nBuilt in greeting.rs, with a test.",
        bump: Some("minor".to_owned()),
    })
    .await
    .unwrap();
    let full = merged_effort(&project, "Typo", Some("patch")).await;
    update!(Effort::query().filter(Effort::id.eq(full.id)) { spec_title: "Fix a typo" })
        .await
        .unwrap();

    let release = cut_release(&app, &project, json!({})).await;

    assert_eq!(release.version, "0.2.0", "the Quick Effort's Bump counts");
    assert!(
        release.notes.contains("- Greets the user by name on the start page."),
        "{}",
        release.notes
    );
    assert!(!release.notes.contains("greeting.rs"), "{}", release.notes);
    assert!(release.notes.contains("- Fix a typo"), "{}", release.notes);
    assert_eq!(
        Effort::find_or_fail(quick.id).await.unwrap().release_id,
        Some(release.id)
    );
}

#[laravel::test]
async fn a_release_whose_gate_fails_holds_merges_back_until_it_is_retried(app: Application) {
    let marker = std::env::temp_dir().join(format!("loom-release-pass-{}", laravel::str::random(8)));
    let (project, origin) = github_project(
        &app,
        "retry",
        &[
            (
                "config.yaml",
                "versioning:\n  files:\n    - path: Cargo.toml\n      kind: cargo\n",
            ),
            (
                "gates/marker.yaml",
                &node_check(&format!("require(''fs'').existsSync(''{}'')", slashes(&marker))),
            ),
        ],
    )
    .await;
    git(&PathBuf::from(&project.path), &["tag", "v0.1.0"]);
    git(&PathBuf::from(&project.path), &["push", "-q", "origin", "v0.1.0"]);
    merged_effort(&project, "Fix a typo", Some("patch")).await;
    let main_before = git(&origin, &["rev-parse", "main"]);

    let release = cut_release(&app, &project, json!({})).await;
    app.post(format!("/releases/{}/approval", release.id))
        .await
        .assert_redirect();
    let failed = release_in_state(release.id, state::FAILED).await;

    assert!(
        failed.error.as_deref().unwrap().contains("marker"),
        "{:?}",
        failed.error
    );
    assert!(!failed.tagged);
    assert_eq!(git(&origin, &["rev-parse", "main"]), main_before, "nothing was pushed");
    assert_eq!(git(&origin, &["tag", "--list", "v0.1.1"]), "");

    // A Release under way holds the Project's merges back.
    let waiting = create!(Effort {
        user_id: (User::find_implicit().await.unwrap().id),
        project_id: project.id,
        title: "Ready to merge",
        idea: "",
        slug: "ready",
        branch: "loom/ready",
        worktree_path: "",
        stage: stage::MERGE,
        pr_number: 7,
    })
    .await
    .unwrap();
    app.post(format!("/efforts/{}/merge", waiting.id))
        .await
        .assert_redirect();
    let waiting = Effort::find_or_fail(waiting.id).await.unwrap();
    assert_eq!((waiting.stage.as_str(), waiting.busy), (stage::MERGE, None));

    std::fs::write(&marker, "").unwrap();
    app.post(format!("/releases/{}/retry", release.id))
        .await
        .assert_redirect();
    tagged_release(release.id).await;

    assert!(git(&origin, &["show", "main:Cargo.toml"]).contains("version = \"0.1.1\""));
    assert_eq!(
        git(&origin, &["rev-parse", "v0.1.1^{commit}"]),
        git(&origin, &["rev-parse", "main"])
    );
}

#[laravel::test]
async fn the_first_release_takes_the_version_in_the_files_as_it_is(app: Application) {
    // Untagged, so there is nothing to publish on GitHub and the Release goes all the way out.
    let (project, origin) = github_project(
        &app,
        "first",
        &[(
            "config.yaml",
            "versioning:\n  tag: none\n  source: Cargo.toml\n  files:\n    - path: Cargo.toml\n      kind: cargo\n",
        )],
    )
    .await;
    let main_before = git(&origin, &["rev-parse", "main"]);

    let first = cut_release(&app, &project, json!({})).await;
    assert_eq!((first.version.as_str(), first.bump.as_str()), ("0.1.0", "none"));

    app.post(format!("/releases/{}/approval", first.id))
        .await
        .assert_redirect();
    let first = release_in_state(first.id, state::PUBLISHED).await;

    assert_eq!(first.error, None);
    // The test's GitHub origin takes pushes only, so the checkout couldn't fetch what the Release pushed.
    assert!(
        first
            .fast_forward_failed
            .as_deref()
            .is_some_and(|failed| failed.starts_with("Loom couldn't fetch from origin")),
        "{:?}",
        first.fast_forward_failed
    );
    assert_eq!(
        git(&origin, &["rev-parse", "main"]),
        main_before,
        "nothing needed a version commit"
    );

    // With nothing merged since, a Release needs the user's Bump or Version.
    app.post(format!("/projects/{}/releases", project.id))
        .json(json!({}))
        .await
        .assert_redirect();
    assert_eq!(
        Release::query()
            .filter(Release::project_id.eq(project.id))
            .count()
            .await
            .unwrap(),
        1
    );

    app.post(format!("/projects/{}/releases", project.id))
        .json(json!({ "bump": "none" }))
        .await
        .assert_redirect();
    assert_eq!(
        Release::query()
            .filter(Release::project_id.eq(project.id))
            .count()
            .await
            .unwrap(),
        1,
        "a Bump of none would release 0.1.0 again"
    );

    app.post(format!("/projects/{}/releases", project.id))
        .json(json!({ "version": "0.0.9" }))
        .await
        .assert_invalid(&["version"]);

    let exact = cut_release(&app, &project, json!({ "version": "1.0.0" })).await;
    assert_eq!(
        (exact.version.as_str(), exact.bump.as_str()),
        ("1.0.0", "major"),
        "the Gates are told how far a Version set by hand moves"
    );

    app.put(format!("/releases/{}", exact.id))
        .json(json!({ "bump": "patch" }))
        .await
        .assert_redirect();
    assert_eq!(Release::find_or_fail(exact.id).await.unwrap().version, "0.1.1");

    app.delete(format!("/releases/{}", exact.id)).await.assert_redirect();
    assert_eq!(Release::find_or_fail(exact.id).await.unwrap().state, state::ENDED);
}

#[laravel::test]
async fn artifacts_see_the_release_notes_and_a_workspace_member_moves_the_workspaces_lock(app: Application) {
    let (project, origin) = github_project(
        &app,
        "workspace",
        &[
            (
                "config.yaml",
                "versioning:\n  files:\n    - path: Cargo.toml\n      kind: cargo\n    - path: desktop/Cargo.toml\n      kind: cargo\n",
            ),
            (
                "artifacts/notes.yaml",
                "run: 'node -e \"require(''fs'').writeFileSync(''notes.txt'', process.env.LOOM_RELEASE_NOTES); process.exit(process.env.LOOM_RELEASE_NOTES === ''Desktop, at last.'' ? 0 : 1)\"'\nfiles: [notes.txt]\n",
            ),
        ],
    )
    .await;
    let path = PathBuf::from(&project.path);
    std::fs::create_dir_all(path.join("desktop")).unwrap();
    std::fs::write(
        path.join("desktop/Cargo.toml"),
        "[package]\nname = \"widget-desktop\"\nversion = \"0.1.0\"\nedition = \"2024\"\n",
    )
    .unwrap();
    std::fs::write(
        path.join("Cargo.lock"),
        format!("{CARGO_LOCK}\n[[package]]\nname = \"widget-desktop\"\nversion = \"0.1.0\"\n"),
    )
    .unwrap();
    git(&path, &["add", "-A"]);
    git(&path, &["commit", "-q", "-m", "a desktop app"]);
    git(&path, &["push", "-q", "origin", "main"]);
    git(&path, &["tag", "v0.1.0"]);
    git(&path, &["push", "-q", "origin", "v0.1.0"]);
    merged_effort(&project, "Add a desktop app", Some("minor")).await;

    let release = cut_release(&app, &project, json!({})).await;
    app.put(format!("/releases/{}", release.id))
        .json(json!({ "notes": "Desktop, at last." }))
        .await
        .assert_redirect();
    app.post(format!("/releases/{}/approval", release.id))
        .await
        .assert_redirect();
    tagged_release(release.id).await;

    let lock = git(&origin, &["show", "main:Cargo.lock"]);
    assert_eq!(lock.matches("version = \"0.2.0\"").count(), 2, "{lock}");
    assert!(git(&origin, &["show", "main:desktop/Cargo.toml"]).contains("version = \"0.2.0\""));
}

#[laravel::test]
async fn a_project_that_doesnt_merge_through_github_pull_requests_cuts_no_releases(app: Application) {
    let config = "versioning:\n  files:\n    - path: Cargo.toml\n      kind: cargo\n";
    let (bare, _) = versioned_project(&app, "bare-origin", &[("config.yaml", config)]).await;
    let (local, _) = github_project(
        &app,
        "merges-locally",
        &[("config.yaml", &format!("merge_via: local\n{config}"))],
    )
    .await;

    for project in [&bare, &local] {
        merged_effort(project, "Fix a typo", Some("patch")).await;

        app.post(format!("/projects/{}/releases", project.id))
            .json(json!({}))
            .await
            .assert_redirect();

        assert_eq!(
            Release::query()
                .filter(Release::project_id.eq(project.id))
                .count()
                .await
                .unwrap(),
            0,
            "{} cut a Release",
            project.path
        );
        app.get(format!("/projects/{}", project.id))
            .await
            .assert_inertia()
            .equals("releases.next", Value::Null)
            .equals("releases.next_error", Value::Null)
            .equals(
                "releases.unavailable",
                "Releases are published on GitHub, so only a Project whose Efforts merge through GitHub pull requests can cut them.",
            );
    }
}

#[laravel::test]
async fn a_failed_release_isnt_retried_once_its_project_no_longer_merges_through_github(app: Application) {
    let config = "merge_via: local\nversioning:\n  files:\n    - path: Cargo.toml\n      kind: cargo\n";
    let (project, origin) = github_project(&app, "retry-local", &[("config.yaml", config)]).await;
    let release = create!(Release {
        user_id: (User::find_implicit().await.unwrap().id),
        project_id: project.id,
        state: state::FAILED,
        version: "0.2.0",
        bump: "minor",
        notes: "Notes",
        tag: "v0.2.0",
        error: "The Gate failed.",
    })
    .await
    .unwrap();

    app.post(format!("/releases/{}/retry", release.id))
        .await
        .assert_redirect();

    let release = Release::find_or_fail(release.id).await.unwrap();
    assert_eq!((release.state.as_str(), release.busy), (state::FAILED, None));
    assert_eq!(git(&origin, &["tag", "--list"]), "");
}

fn served() -> Application {
    app::testing::create_with([("LOOM_SERVED", "true".to_owned())])
}

#[laravel::test(app = served)]
async fn a_release_belongs_to_the_user_who_cut_it(app: Application) {
    let ada = create!(User::factory() { name: "Ada" }).await.unwrap();
    let (path, _) = package_repository(
        "release-owner",
        &[(
            "config.yaml",
            "versioning:
  files:
    - path: Cargo.toml
      kind: cargo
",
        )],
        true,
    );
    app.post("/projects")
        .acting_as(&ada)
        .json(json!({ "path": path.display().to_string() }))
        .await
        .assert_redirect();
    let project = latest_project().await;
    merged_effort(&project, "Greeting", Some("minor")).await;

    app.post(format!("/projects/{}/releases", project.id))
        .acting_as(&ada)
        .json(json!({}))
        .await
        .assert_redirect();

    let release = Release::query().first().await.unwrap().expect("a Release");
    assert_eq!(release.user_id, ada.id);
}

async fn user(name: &str) -> User {
    support::with_profile(
        create!(User::factory() { name: name, email: (format!("{}@example.com", name.to_lowercase())) })
            .await
            .unwrap(),
    )
    .await
}

/// A versioned Project on GitHub that `by` registered.
async fn shared_project(app: &Application, name: &str, by: &User) -> Project {
    let (path, _) = package_repository(
        name,
        &[(
            "config.yaml",
            "versioning:\n  files:\n    - path: Cargo.toml\n      kind: cargo\n",
        )],
        true,
    );
    app.post("/projects")
        .acting_as(by)
        .json(json!({ "path": path.display().to_string() }))
        .await
        .assert_redirect();

    latest_project().await
}

async fn release_of(user: &User, project: &Project, state: &str) -> Release {
    create!(Release {
        user_id: user.id,
        project_id: project.id,
        state: state,
        version: "0.2.0",
        bump: "minor",
        notes: "",
    })
    .await
    .unwrap()
}

#[laravel::test(app = served)]
async fn every_user_sees_a_projects_releases_but_only_its_user_acts_on_one(app: Application) {
    let ada = user("Ada").await;
    let grace = user("Grace").await;
    let project = shared_project(&app, "release-shared", &ada).await;
    let draft = release_of(&ada, &project, state::DRAFT).await;

    let page = app.get(format!("/releases/{}", draft.id)).acting_as(&grace).await;
    page.assert_inertia().component("Releases/Show").equals("mine", false);
    let page = app.get(format!("/projects/{}", project.id)).acting_as(&grace).await;
    assert_eq!(
        page.assert_inertia().page().props["releases"]["history"][0]["id"],
        draft.id
    );

    app.post(format!("/releases/{}/approval", draft.id))
        .acting_as(&grace)
        .await
        .assert_status(403);
    app.put(format!("/releases/{}", draft.id))
        .acting_as(&grace)
        .json(json!({ "notes": "Mine now" }))
        .await
        .assert_status(403);
    app.delete(format!("/releases/{}", draft.id))
        .acting_as(&grace)
        .await
        .assert_status(403);
    let mut draft = Release::find_or_fail(draft.id).await.unwrap();
    assert_eq!((draft.state.as_str(), draft.notes.as_str()), (state::DRAFT, ""));

    update!(draft { state: state::FAILED }).await.unwrap();
    app.post(format!("/releases/{}/retry", draft.id))
        .acting_as(&grace)
        .await
        .assert_status(403);
    app.delete(format!("/releases/{}", draft.id))
        .acting_as(&grace)
        .await
        .assert_status(403);
    assert_eq!(Release::find_or_fail(draft.id).await.unwrap().state, state::FAILED);

    app.delete(format!("/releases/{}", draft.id))
        .acting_as(&ada)
        .await
        .assert_redirect();
    assert_eq!(Release::find_or_fail(draft.id).await.unwrap().state, state::ENDED);
}

#[laravel::test(app = served)]
async fn a_second_release_is_refused_while_another_users_is_under_way(app: Application) {
    let ada = user("Ada").await;
    let grace = user("Grace").await;
    let project = shared_project(&app, "release-race", &ada).await;
    merged_effort(&project, "Greeting", Some("minor")).await;
    release_of(&ada, &project, state::GATING).await;

    let response = app
        .post(format!("/projects/{}/releases", project.id))
        .acting_as(&grace)
        .header("Referer", format!("/projects/{}", project.id))
        .json(json!({}))
        .follow_redirects()
        .await;

    assert_eq!(
        response.assert_inertia().page().flash["error"],
        "Release 0.2.0 is still under way."
    );
    assert_eq!(
        Release::query()
            .filter(Release::project_id.eq(project.id))
            .count()
            .await
            .unwrap(),
        1
    );
}

#[laravel::test(app = served)]
async fn a_removed_users_release_holds_the_project_back_no_longer(app: Application) {
    let ada = user("Ada").await;
    let grace = user("Grace").await;
    let project = shared_project(&app, "release-after-removal", &ada).await;
    merged_effort(&project, "Greeting", Some("minor")).await;
    let abandoned = release_of(&ada, &project, state::DRAFT).await;
    ada.remove().await.unwrap();

    app.post(format!("/projects/{}/releases", project.id))
        .acting_as(&grace)
        .json(json!({}))
        .await
        .assert_redirect();

    let cut = Release::query()
        .filter(Release::project_id.eq(project.id) & Release::id.ne(abandoned.id))
        .first()
        .await
        .unwrap()
        .expect("Grace's Release");
    assert_eq!(cut.user_id, grace.id);
}

const NO_TOKEN: &str = "Set a GitHub token in your settings for Loom to reach GitHub as you.";

/// A versioned Project on (fake) GitHub that `by` registered, at a released 0.1.0 with a minor
/// Effort merged since. Each push notes the `GH_TOKEN` git ran with and the config Loom gave it.
async fn releasable_on_github(app: &Application, name: &str, by: &User) -> (Project, PathBuf) {
    let project = shared_project(app, name, by).await;
    let path = PathBuf::from(&project.path);
    std::fs::write(
        path.join(".git/fake-github.json"),
        json!({ "issues": [], "labels": [], "releases": [] }).to_string(),
    )
    .unwrap();
    std::fs::write(
        path.join(".git/hooks/pre-push"),
        "#!/bin/sh\necho \"token=${GH_TOKEN:-none} config=${GIT_CONFIG_PARAMETERS:-none}\" >> \"$(git rev-parse --git-common-dir)/pushes.log\"\n",
    )
    .unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(path.join(".git/hooks/pre-push"), std::fs::Permissions::from_mode(0o755)).unwrap();
    }
    git(&path, &["tag", "v0.1.0"]);
    git(&path, &["push", "-q", "origin", "v0.1.0"]);
    std::fs::remove_file(path.join(".git/pushes.log")).ok();
    merged_effort(&project, "Greeting", Some("minor")).await;

    let origin = path.with_extension("origin.git");

    (project, origin)
}

async fn cut_and_approve(app: &Application, user: &User, project: &Project) -> Release {
    app.post(format!("/projects/{}/releases", project.id))
        .acting_as(user)
        .json(json!({}))
        .await
        .assert_redirect();
    let release = Release::query()
        .order_by(Release::id.desc())
        .first()
        .await
        .unwrap()
        .expect("a Release");
    app.post(format!("/releases/{}/approval", release.id))
        .acting_as(user)
        .await
        .assert_redirect();

    eventually("the Release to settle", async || {
        Release::find(release.id).await.unwrap().filter(|release| {
            release.busy.is_none() && [state::PUBLISHED, state::FAILED].contains(&release.state.as_str())
        })
    })
    .await
}

fn pushes(path: &Path) -> Vec<String> {
    std::fs::read_to_string(path.join(".git/pushes.log"))
        .unwrap_or_default()
        .lines()
        .map(str::to_owned)
        .collect()
}

fn published_with(path: &Path) -> Vec<(String, Value)> {
    let github: Value =
        serde_json::from_str(&std::fs::read_to_string(path.join(".git/fake-github.json")).unwrap()).unwrap();

    github["log"]
        .as_array()
        .cloned()
        .unwrap_or_default()
        .iter()
        .map(|logged| {
            let args = logged["args"].as_array().unwrap();
            let command = format!("{} {}", args[0].as_str().unwrap(), args[1].as_str().unwrap());

            (command, logged["token"].clone())
        })
        .collect()
}

#[laravel::test(app = served)]
async fn a_release_pushes_tags_and_publishes_with_the_token_of_the_user_who_cut_it(app: Application) {
    let ada = user("Ada").await;
    app.put("/settings/github-token")
        .acting_as(&ada)
        .form([("github_token", "ghp_ada")])
        .await
        .assert_valid(&["github_token"]);
    let (project, origin) = releasable_on_github(&app, "release-token", &ada).await;

    let release = cut_and_approve(&app, &ada, &project).await;

    assert_eq!(release.state, state::PUBLISHED, "{:?}", release.error);
    assert_eq!(
        release.url.as_deref(),
        Some("https://github.com/acme/widgets/releases/tag/v0.2.0")
    );
    assert!(git(&origin, &["show", "main:Cargo.toml"]).contains("version = \"0.2.0\""));
    assert_eq!(git(&origin, &["tag", "--list"]), "v0.1.0\nv0.2.0");
    assert_eq!(
        published_with(Path::new(&project.path)),
        [
            ("release create".to_owned(), json!("ghp_ada")),
            ("release edit".to_owned(), json!("ghp_ada")),
        ]
    );

    let pushed = pushes(Path::new(&project.path));
    assert_eq!(pushed.len(), 2, "the version commit and its tag: {pushed:?}");
    for push in pushed {
        assert!(push.starts_with("token=ghp_ada "), "{push}");
        assert!(push.contains("auth git-credential"), "{push}");
    }
}

#[laravel::test(app = served)]
async fn a_release_cut_by_a_user_without_a_token_stops_before_it_pushes(app: Application) {
    let bob = user("Bob").await;
    let (project, origin) = releasable_on_github(&app, "release-no-token", &bob).await;
    let main_before = git(&origin, &["rev-parse", "main"]);

    let release = cut_and_approve(&app, &bob, &project).await;

    assert_eq!(release.state, state::FAILED);
    assert!(
        release.error.as_deref().unwrap_or_default().contains(NO_TOKEN),
        "{:?}",
        release.error
    );
    assert!(!release.tagged);
    assert_eq!(git(&origin, &["rev-parse", "main"]), main_before);
    assert!(pushes(Path::new(&project.path)).is_empty());
    assert!(published_with(Path::new(&project.path)).is_empty());
}
