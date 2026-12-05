mod support;

use std::path::{Path, PathBuf};

use laravel::testing::prelude::*;
use support::repository;

fn folder(name: &str) -> PathBuf {
    let path = std::env::temp_dir().join(format!("loom-test-{name}-{}", laravel::str::random(8)));
    std::fs::create_dir_all(&path).unwrap();

    path
}

fn listing_of(path: &Path) -> String {
    let encoded: String = path
        .to_string_lossy()
        .bytes()
        .map(|byte| match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (byte as char).to_string(),
            _ => format!("%{byte:02X}"),
        })
        .collect();

    format!("/folders?path={encoded}")
}

fn app_with_no_time_to_list() -> Application {
    app::testing::configure()
        .with_env("DATABASE_URL", app::testing::database())
        .with_env("LOOM_FOLDER_TIMEOUT_MS", "0")
        .create()
}

#[laravel::test]
async fn without_a_path_the_shortcuts_are_the_drives_the_home_folder_and_the_registered_projects(app: Application) {
    let project = repository("shortcuts");
    app.post("/projects")
        .form([("path", project.to_string_lossy().as_ref())])
        .await
        .assert_redirect();
    let registered = app::models::Project::query().first().await.unwrap().unwrap();

    let response = app.get("/folders").await;

    response.assert_ok();
    let shortcuts = response.json()["shortcuts"].as_array().unwrap().clone();
    let of_kind = |kind: &str| -> Vec<serde_json::Value> {
        shortcuts
            .iter()
            .filter(|shortcut| shortcut["kind"] == kind)
            .cloned()
            .collect()
    };

    let drives = of_kind("drive");
    assert!(!drives.is_empty(), "no drives in {shortcuts:?}");
    let system_drive = if cfg!(windows) {
        format!("{}\\", std::env::var("SystemDrive").unwrap())
    } else {
        "/".to_owned()
    };
    assert!(
        drives
            .iter()
            .any(|drive| drive["path"].as_str().unwrap().eq_ignore_ascii_case(&system_drive)),
        "{system_drive} missing from {drives:?}"
    );

    let home = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")).unwrap();
    assert_eq!(of_kind("home")[0]["path"], home);

    let projects = of_kind("project");
    assert_eq!(projects.len(), 1);
    assert_eq!(projects[0]["name"], registered.name);
    assert_eq!(projects[0]["path"], registered.path);
}

#[laravel::test]
async fn a_listing_holds_the_names_of_the_folders_one_level_down_and_nothing_else(app: Application) {
    let root = folder("listing");
    std::fs::create_dir_all(root.join("beta").join("deeper")).unwrap();
    std::fs::create_dir_all(root.join("Alpha")).unwrap();
    std::fs::write(root.join("notes.txt"), "secret").unwrap();
    std::fs::write(root.join("beta").join("inside.txt"), "secret").unwrap();

    app.get(listing_of(&root))
        .await
        .assert_ok()
        .assert_json(json!({ "path": root.to_string_lossy(), "folders": ["Alpha", "beta"], "error": null }))
        .assert_json_count_at("folders", 2)
        .assert_dont_see("secret")
        .assert_dont_see("deeper");
}

#[laravel::test]
async fn a_folder_that_does_not_exist_is_reported_as_an_error(app: Application) {
    let missing = folder("missing").join("nowhere");

    app.get(listing_of(&missing))
        .await
        .assert_ok()
        .assert_json(json!({ "folders": null, "error": "This folder doesn't exist." }));
}

#[laravel::test]
async fn a_relative_path_is_refused(app: Application) {
    app.get("/folders?path=code%2Fmine")
        .await
        .assert_ok()
        .assert_json(json!({ "folders": null, "error": "Give the folder's full path." }));
}

#[cfg(windows)]
#[laravel::test]
async fn an_unreadable_folder_is_reported_as_an_error(app: Application) {
    let locked = folder("unreadable");
    std::fs::create_dir_all(locked.join("inside")).unwrap();
    let user = std::env::var("USERNAME").unwrap();
    let icacls = |arguments: &[&str]| {
        let status = std::process::Command::new("icacls")
            .arg(&locked)
            .args(arguments)
            .output()
            .unwrap()
            .status;
        assert!(status.success(), "icacls {arguments:?} failed");
    };
    icacls(&["/deny", &format!("{user}:(RD)")]);

    let response = app.get(listing_of(&locked)).await;

    icacls(&["/remove:d", &user]);
    response
        .assert_ok()
        .assert_json(json!({ "folders": null, "error": "Loom may not read this folder." }));
}

#[laravel::test(app = app_with_no_time_to_list)]
async fn a_folder_that_takes_too_long_gives_up_without_failing_the_request(app: Application) {
    let slow = folder("slow");
    for index in 0..3 {
        std::fs::create_dir(slow.join(format!("folder-{index}"))).unwrap();
    }

    app.get(listing_of(&slow))
        .await
        .assert_ok()
        .assert_json(json!({ "folders": null, "error": "This folder took too long to answer." }));
}

#[laravel::test]
async fn listings_go_through_the_session_and_its_request_forgery_protection(app: Application) {
    app.get("/folders")
        .await
        .assert_ok()
        .assert_cookie_present("XSRF-TOKEN");
}

fn encode(text: &str) -> String {
    text.bytes()
        .map(|byte| match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (byte as char).to_string(),
            _ => format!("%{byte:02X}"),
        })
        .collect()
}

fn project_listing(root: &Path, path: &str) -> String {
    format!(
        "/snapshot-folders?root={}&path={}",
        encode(&root.to_string_lossy()),
        encode(path)
    )
}

fn write(root: &Path, file: &str, contents: &str) {
    let file = root.join(file);
    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
    std::fs::write(file, contents).unwrap();
}

#[laravel::test]
async fn project_mode_lists_the_folders_inside_a_path_relative_to_the_project(app: Application) {
    let root = folder("project-mode");
    std::fs::create_dir_all(root.join("src").join("lib").join("deep")).unwrap();
    std::fs::create_dir_all(root.join("src").join("app")).unwrap();

    app.get(project_listing(&root, ""))
        .await
        .assert_ok()
        .assert_json(json!({ "path": "", "folders": ["src"], "error": null }));
    app.get(project_listing(&root, "src"))
        .await
        .assert_ok()
        .assert_json(json!({ "path": "src", "folders": ["app", "lib"], "error": null }));
    app.get(project_listing(&root, "src/lib"))
        .await
        .assert_ok()
        .assert_json(json!({ "path": "src/lib", "folders": ["deep"], "error": null }));
}

#[laravel::test]
async fn project_mode_refuses_paths_that_lead_outside_the_project(app: Application) {
    let parent = folder("escapes");
    let root = parent.join("project");
    std::fs::create_dir_all(root.join("src")).unwrap();
    std::fs::create_dir_all(parent.join("sibling")).unwrap();
    let refused = json!({ "folders": null, "error": "Only folders inside the Project can be chosen." });

    let absolute = parent.join("sibling").to_string_lossy().into_owned();
    let from_the_drive_root = if cfg!(windows) { r"\sibling" } else { "/sibling" };

    for escape in ["..", "../sibling", "src/../..", &absolute, from_the_drive_root] {
        app.get(project_listing(&root, escape))
            .await
            .assert_ok()
            .assert_json(refused.clone());
    }
}

#[laravel::test]
async fn project_mode_hides_version_control_loom_and_ignored_folders(app: Application) {
    let root = folder("hidden");
    for kept in ["src/lib", "src/vendor", "docs"] {
        std::fs::create_dir_all(root.join(kept)).unwrap();
    }
    for hidden in [
        ".svn",
        ".git",
        ".loom/worktrees",
        "build",
        "src/node_modules",
        "src/obj",
    ] {
        std::fs::create_dir_all(root.join(hidden)).unwrap();
    }
    write(&root, ".gitignore", "build/\n");
    write(&root, "src/.gitignore", "obj/\n");
    write(&root, ".loom/config.yaml", "ignore:\n  - node_modules/\n");

    app.get(project_listing(&root, ""))
        .await
        .assert_ok()
        .assert_json(json!({ "folders": ["docs", "src"], "error": null }));
    app.get(project_listing(&root, "src"))
        .await
        .assert_ok()
        .assert_json(json!({ "folders": ["lib", "vendor"], "error": null }));
    app.get(project_listing(&root, ".svn"))
        .await
        .assert_ok()
        .assert_json(json!({ "folders": null }));
}
