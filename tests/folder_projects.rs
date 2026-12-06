mod support;

use std::path::Path;

use app::models::project::snapshot_state;
use app::models::{Project, User};
use laravel::model::create;
use laravel::testing::prelude::*;
use serde_json::Value;
use support::{eventually, git, plain_folder, repository};

async fn register(app: &Application, path: &Path) -> Project {
    app.post("/projects")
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

async fn snapshot_done(project: &Project) -> Project {
    eventually("the first Snapshot", async || {
        let project = Project::find_or_fail(project.id).await.unwrap();
        assert_ne!(
            project.snapshot_state.as_deref(),
            Some(snapshot_state::FAILED),
            "{project:?}"
        );

        (project.snapshot_state.as_deref() == Some(snapshot_state::DONE)).then_some(project)
    })
    .await
}

/// The files in the Project's latest Snapshot.
fn snapshot_files(project: &Project) -> Vec<String> {
    let git_dir = project.git_dir.as_deref().expect("Loom's repository for the folder");
    let listing = git(
        Path::new(git_dir),
        &["--git-dir", git_dir, "ls-tree", "-r", "--name-only", "main"],
    );

    listing.lines().map(str::to_owned).collect()
}

fn write(folder: &Path, file: &str, contents: &str) {
    let file = folder.join(file);
    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
    std::fs::write(file, contents).unwrap();
}

#[laravel::test]
async fn a_plain_folder_registers_as_a_folder_project_without_a_git_folder_in_it(app: Application) {
    let folder = plain_folder("plain");

    let project = register(&app, &folder).await;

    assert_eq!(Path::new(&project.path), folder.as_path());
    let project = snapshot_done(&project).await;
    assert!(!folder.join(".git").exists());
    assert_eq!(snapshot_files(&project), vec!["src/main.c"]);

    app.get(format!("/projects/{}", project.id))
        .await
        .assert_inertia()
        .component("Projects/Show")
        .equals("project.folder", true)
        .equals("project.snapshot.state", "done")
        .equals("project.efforts_refused", Value::Null);
}

#[laravel::test]
async fn a_sub_folder_of_a_git_repository_registers_as_the_repository_root(app: Application) {
    let repository = repository("sub-folder");
    let sub_folder = repository.join("src").join("deep");
    std::fs::create_dir_all(&sub_folder).unwrap();

    let project = register(&app, &sub_folder).await;

    assert_eq!(
        std::fs::canonicalize(&project.path).unwrap(),
        std::fs::canonicalize(&repository).unwrap()
    );
    assert_eq!(project.git_dir, None);

    app.get(format!("/projects/{}", project.id))
        .await
        .assert_inertia()
        .equals("project.folder", false)
        .equals("project.snapshot", Value::Null);
}

#[laravel::test]
async fn a_folder_that_does_not_exist_is_refused(app: Application) {
    let missing = std::env::temp_dir().join(format!("loom-test-missing-{}", laravel::str::random(8)));

    app.post("/projects")
        .json(json!({ "path": missing.display().to_string() }))
        .await
        .assert_invalid(&["path"]);
}

#[laravel::test]
async fn a_snapshot_holds_only_the_snapshot_paths_and_leaves_out_what_is_ignored(app: Application) {
    let folder = plain_folder("paths");
    write(&folder, "src/build/out.o", "binary");
    write(&folder, "src/.gitignore", "build/\n");
    write(&folder, "src/node_modules/left-pad/index.js", "module.exports = 1;\n");
    write(&folder, "src/lib/util.c", "int util;\n");
    write(&folder, "src/lib/.svn/entries", "svn");
    write(&folder, "docs/readme.txt", "not snapshotted\n");
    write(&folder, "vendor/big.c", "not snapshotted\n");
    write(&folder, ".loom/worktrees/old/file.txt", "Loom's own\n");
    write(
        &folder,
        ".loom/config.yaml",
        "snapshot:\n  paths:\n    - src\n    - .loom\nignore:\n  - node_modules/\n",
    );

    let project = snapshot_done(&register(&app, &folder).await).await;

    assert_eq!(
        snapshot_files(&project),
        vec![".loom/config.yaml", "src/.gitignore", "src/lib/util.c", "src/main.c"]
    );
    assert!(!folder.join(".git").exists());
}

#[laravel::test]
async fn an_unknown_snapshot_key_is_reported(app: Application) {
    let folder = plain_folder("strict");
    write(&folder, ".loom/config.yaml", "snapshot:\n  pathz:\n    - src\n");

    let project = snapshot_done(&register(&app, &folder).await).await;

    app.get(format!("/projects/{}", project.id))
        .await
        .assert_inertia()
        .satisfies::<String>("config.error", |error| error.contains("pathz"));
}

#[laravel::test]
async fn efforts_are_refused_until_the_first_snapshot_is_done(app: Application) {
    let folder = plain_folder("refused");
    let project = create!(Project {
        name: "refused",
        path: folder.display().to_string(),
        git_dir: Some(folder.with_extension("git").display().to_string()),
        snapshot_state: Some(snapshot_state::TAKING.to_owned()),
    })
    .await
    .unwrap();

    app.get(format!("/projects/{}", project.id))
        .await
        .assert_inertia()
        .equals("project.snapshot.state", "taking")
        .satisfies::<String>("project.efforts_refused", |reason| reason.contains("first Snapshot"));

    app.post(format!("/projects/{}/efforts", project.id))
        .json(json!({ "title": "Too early", "idea": "Start before the Snapshot." }))
        .await
        .assert_redirect();

    assert_eq!(app::models::Effort::query().count().await.unwrap(), 0);
}

#[laravel::test]
async fn a_folder_project_tracks_and_merges_locally_whatever_its_config_says(app: Application) {
    let folder = plain_folder("impossible");
    write(
        &folder,
        ".loom/config.yaml",
        "tracker: github\nmerge_via: pull_request\n",
    );

    let project = snapshot_done(&register(&app, &folder).await).await;

    app.get(format!("/projects/{}", project.id))
        .await
        .assert_inertia()
        .equals("config.tracker", "local")
        .equals("config.merge_via", "local")
        .equals("config.github_url", Value::Null)
        .satisfies::<String>("config.error", |error| {
            error.contains("tracker is github")
                && error.contains("merge_via is pull_request")
                && error.contains("Folder Project")
        });
}

fn snapshot_count(project: &Project) -> usize {
    let git_dir = project.git_dir.as_deref().unwrap();

    git(
        Path::new(git_dir),
        &["--git-dir", git_dir, "rev-list", "--count", "main"],
    )
    .parse()
    .unwrap()
}

#[laravel::test]
async fn a_snapshot_commits_only_what_changed_since_the_last(app: Application) {
    let folder = plain_folder("again");
    let project = snapshot_done(&register(&app, &folder).await).await;
    assert_eq!(snapshot_count(&project), 1);

    app::factory::snapshots::take(&project).await.unwrap();
    assert_eq!(snapshot_count(&project), 1, "nothing changed, so nothing was committed");

    write(&folder, "src/main.c", "int main(void);\n");
    write(&folder, "docs/notes.txt", "notes\n");
    app::factory::snapshots::take(&project).await.unwrap();
    assert_eq!(snapshot_count(&project), 2);
    assert_eq!(snapshot_files(&project), vec!["docs/notes.txt", "src/main.c"]);

    write(
        &folder,
        ".loom/config.yaml",
        "snapshot:\n  paths: [docs]\nignore: ['*.c']\n",
    );
    app::factory::snapshots::take(&project).await.unwrap();
    assert_eq!(snapshot_files(&project), vec!["docs/notes.txt"]);
}

#[laravel::test]
async fn removing_a_folder_project_leaves_its_folder_alone(app: Application) {
    let folder = plain_folder("removed");
    let project = snapshot_done(&register(&app, &folder).await).await;
    let git_dir = project.git_dir.clone().unwrap();

    app.delete(format!("/projects/{}", project.id)).await.assert_redirect();

    assert!(
        !Path::new(&git_dir).exists(),
        "Loom's repository for the folder is gone"
    );
    assert_eq!(
        std::fs::read_to_string(folder.join("src/main.c")).unwrap(),
        "int main;\n"
    );
    assert!(folder.join(".svn/wc.db").exists());
}

fn config_text(folder: &Path) -> String {
    std::fs::read_to_string(folder.join(".loom/config.yaml")).unwrap()
}

#[laravel::test]
async fn registering_a_folder_project_with_chosen_paths_writes_them_into_its_config(app: Application) {
    let folder = plain_folder("chosen");
    write(&folder, "docs/readme.txt", "docs\n");
    write(&folder, "tools/build/run.cmd", "run\n");

    app.post("/projects")
        .json(json!({ "path": folder.display().to_string(), "snapshot_paths": ["src", "tools/build"] }))
        .await
        .assert_redirect();
    let project = snapshot_done(&Project::query().first().await.unwrap().unwrap()).await;

    assert_eq!(
        config_text(&folder),
        "snapshot:\n  paths:\n    - 'src'\n    - 'tools/build'\n"
    );
    assert_eq!(snapshot_files(&project), vec!["src/main.c", "tools/build/run.cmd"]);
    app.get(format!("/projects/{}", project.id))
        .await
        .assert_inertia()
        .equals("config.snapshot_paths", json!(["src", "tools/build"]));
}

#[laravel::test]
async fn registering_a_folder_project_with_everything_writes_no_paths_into_its_config(app: Application) {
    let folder = plain_folder("everything");
    write(&folder, "docs/readme.txt", "docs\n");

    app.post("/projects")
        .json(json!({ "path": folder.display().to_string(), "snapshot_paths": [] }))
        .await
        .assert_redirect();
    let project = snapshot_done(&Project::query().first().await.unwrap().unwrap()).await;

    assert_eq!(config_text(&folder), "snapshot:\n  paths: []\n");
    assert_eq!(
        snapshot_files(&project),
        vec![".loom/config.yaml", "docs/readme.txt", "src/main.c"]
    );
}

#[laravel::test]
async fn snapshot_paths_outside_the_folder_are_refused_at_registration(app: Application) {
    let folder = plain_folder("outside");

    app.post("/projects")
        .json(json!({ "path": folder.display().to_string(), "snapshot_paths": ["../elsewhere"] }))
        .await
        .assert_invalid(&["snapshot_paths"]);

    assert_eq!(Project::query().count().await.unwrap(), 0);
    assert!(!folder.join(".loom").exists());
}

#[laravel::test]
async fn changing_the_snapshot_paths_rewrites_them_keeps_the_rest_and_takes_a_snapshot(app: Application) {
    let folder = plain_folder("changed");
    write(&folder, "docs/readme.txt", "docs\n");
    write(&folder, "vendor/lib.c", "int lib;\n");
    write(
        &folder,
        ".loom/config.yaml",
        "# Loom's settings for this folder\nbase_branch: main\nsnapshot:\n  paths: [src]\n\n# Build output\nignore:\n  - '*.o'\n",
    );
    let project = snapshot_done(&register(&app, &folder).await).await;
    assert_eq!(snapshot_files(&project), vec!["src/main.c"]);

    app.put(format!("/projects/{}/snapshot-paths", project.id))
        .json(json!({ "paths": ["docs", "vendor"] }))
        .await
        .assert_redirect();

    assert_eq!(
        config_text(&folder),
        "# Loom's settings for this folder\nbase_branch: main\nsnapshot:\n  paths:\n    - 'docs'\n    - 'vendor'\n# Build output\nignore:\n  - '*.o'\n"
    );
    eventually("a new Snapshot", async || {
        (snapshot_files(&project) == ["docs/readme.txt", "vendor/lib.c"]).then_some(())
    })
    .await;

    app.put(format!("/projects/{}/snapshot-paths", project.id))
        .json(json!({ "paths": [] }))
        .await
        .assert_redirect();

    assert!(config_text(&folder).contains("snapshot:\n  paths: []\n# Build output\n"));
    eventually("a Snapshot of everything", async || {
        snapshot_files(&project)
            .contains(&"src/main.c".to_owned())
            .then_some(())
    })
    .await;
}

#[laravel::test]
async fn snapshot_paths_outside_the_folder_are_refused_from_the_project_page(app: Application) {
    let folder = plain_folder("refused-paths");
    let project = snapshot_done(&register(&app, &folder).await).await;

    for outside in [
        "..",
        "../elsewhere",
        "src/../../elsewhere",
        r"C:\elsewhere",
        "/elsewhere",
    ] {
        app.put(format!("/projects/{}/snapshot-paths", project.id))
            .json(json!({ "paths": [outside] }))
            .await
            .assert_invalid(&["paths"]);
    }

    assert!(!folder.join(".loom").exists());
}

#[laravel::test]
async fn a_chat_in_a_folder_project_runs_in_the_folder(app: Application) {
    let folder = plain_folder("chat");
    write(&folder, "vendor/lib.c", "int lib;\n");
    write(&folder, ".loom/config.yaml", "snapshot:\n  paths: [src]\n");
    let project = snapshot_done(&register(&app, &folder).await).await;

    app.post("/chats")
        .json(json!({ "prompt": "which tools are denied", "project_id": project.id }))
        .await
        .assert_redirect();
    let chat = support::latest_session().await;

    assert_eq!(chat.cwd, project.path);
    let reply = eventually("Claude Code to say where it runs", async || {
        support::transcript(chat.id)
            .await
            .iter()
            .filter_map(|event| event.data["text"].as_str())
            .find(|text| text.starts_with("denied "))
            .map(str::to_owned)
    })
    .await;
    assert!(reply.ends_with(&format!(" in {}", folder.display())), "{reply}");
    assert!(!reply.contains("Edit("), "{reply}");
}

fn served() -> Application {
    app::testing::create_with([("LOOM_SERVED", "true".to_owned())])
}

#[laravel::test(app = served)]
async fn a_served_users_snapshots_are_still_authored_as_loom(app: Application) {
    let ada = create!(User::factory() { name: "Ada", email: "ada@example.com" })
        .await
        .unwrap();
    let folder = plain_folder("served-snapshot");
    app.post("/projects")
        .acting_as(&ada)
        .json(json!({ "path": folder.display().to_string() }))
        .await
        .assert_redirect();
    let project = snapshot_done(&Project::query().first().await.unwrap().expect("a Project")).await;
    let git_dir = project.git_dir.as_deref().unwrap();

    assert_eq!(
        git(
            Path::new(git_dir),
            &["--git-dir", git_dir, "log", "-1", "--format=%an <%ae>", "main"]
        ),
        "Loom <loom@localhost>"
    );
}
