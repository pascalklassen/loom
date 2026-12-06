use laravel::http::middleware::PreventRequestForgery;
use laravel::prelude::*;

use crate::http::handlers::{
    bug_report_projects, chats, current_profiles, decision_reopens, decision_starts, defender_exclusions, drafts,
    effort_advances, effort_bumps, effort_changes, effort_deletions, effort_errors, effort_fixes, effort_merges,
    effort_retros, effort_starts, efforts, events, folders, gate_runs, home, issue_labels, issues, map_errors, maps,
    profile_logins, profiles, project_commit_setups, project_pulls, project_snapshot_paths, projects,
    release_approvals, release_retries, releases, session_changes, session_commit_messages, session_commits,
    session_events, session_interrupts, session_messages, session_models, session_modes, session_pulls, session_pushes,
    session_retros, sessions, settings, settings_github_tokens, settings_passwords, sign_ins, snapshot_folders,
    ticket_changes, triages, update_installations, user_password_resets, user_restorations, users, waiting_points,
};
use crate::http::middleware::{RequireUser, desktop_only, served_only};

pub fn routes(route: &mut Router) {
    route
        .get("/sign-in", sign_ins::create)
        .without_middleware::<RequireUser>();
    route
        .post("/sign-in", sign_ins::store)
        .without_middleware::<RequireUser>();
    route
        .delete("/sign-in", sign_ins::destroy)
        .without_middleware::<RequireUser>();

    route.get("/", home::show);

    route.middleware(served_only).group(|route| {
        route.get("/users", users::index);
        route.post("/users", users::store);
        route.delete("/users/{user}", users::destroy);
        route.post("/users/{user}/restoration", user_restorations::store);
        route.put("/users/{user}/password", user_password_resets::update);

        route.get("/settings", settings::edit);
        route.put("/settings", settings::update);
        route.put("/settings/password", settings_passwords::update);
        route.put("/settings/github-token", settings_github_tokens::update);
        route.delete("/settings/github-token", settings_github_tokens::destroy);
    });

    route.get("/events", events::index);

    route.post("/chats", chats::store);
    route.delete("/chats/{session}", chats::destroy);

    route.get("/profiles", profiles::index);
    route.post("/profiles", profiles::store);
    route.put("/profiles/{profile}", profiles::update);
    route.delete("/profiles/{profile}", profiles::destroy);
    route.post("/profiles/{profile}/login", profile_logins::store);
    route.put("/profiles/{profile}/login", profile_logins::update);
    route.delete("/profiles/{profile}/login", profile_logins::destroy);
    route.put("/current-profile", current_profiles::update);

    route.middleware(desktop_only).group(|route| {
        route.post("/update/installation", update_installations::store);
        route.delete("/update/installation", update_installations::destroy);
        route.post("/defender-exclusion", defender_exclusions::store);
        route.delete("/defender-exclusion", defender_exclusions::destroy);
    });

    route.get("/sessions/{session}", sessions::show);
    route.delete("/sessions/{session}", sessions::destroy);
    route.get("/sessions/{session}/change", session_changes::show);
    route.get("/sessions/{session}/commits/create", session_commits::create);
    route.post("/sessions/{session}/commits", session_commits::store);
    route.post("/sessions/{session}/commit-messages", session_commit_messages::store);
    route.post("/sessions/{session}/pushes", session_pushes::store);
    route.post("/sessions/{session}/retros", session_retros::store);
    route.post("/sessions/{session}/pulls", session_pulls::store);
    route.get("/sessions/{session}/events", session_events::index);
    route.post("/sessions/{session}/messages", session_messages::store);
    route.post("/sessions/{session}/interrupt", session_interrupts::store);
    route.put("/sessions/{session}/mode", session_modes::update);
    route.put("/sessions/{session}/model", session_models::update);
    route.put("/waiting-points/{id}", waiting_points::update);

    route.get("/folders", folders::index);
    route.get("/snapshot-folders", snapshot_folders::index);

    route.get("/projects", projects::index);
    route.post("/projects", projects::store);
    route.get("/projects/{project}", projects::show);
    route.delete("/projects/{project}", projects::destroy);
    route.put("/projects/{project}/snapshot-paths", project_snapshot_paths::update);
    route.put("/projects/{project}/commit-setup", project_commit_setups::update);
    route.post("/projects/{project}/pulls", project_pulls::store);
    route.post("/projects/{project}/efforts", efforts::store);
    route.post("/projects/{project}/maps", maps::store);
    route.post("/projects/{project}/releases", releases::store);
    route.get("/projects/{project}/issues", issues::index);
    route.post("/projects/{project}/issues", issues::store);
    route.put("/projects/{project}/issues/{issue}/labels", issue_labels::update);
    route.post("/projects/{project}/triages", triages::store);
    route.get("/bug-report-projects", bug_report_projects::index);

    route.get("/releases/{release}", releases::show);
    route.put("/releases/{release}", releases::update);
    route.delete("/releases/{release}", releases::destroy);
    route.post("/releases/{release}/approval", release_approvals::store);
    route.post("/releases/{release}/retry", release_retries::store);

    route.get("/efforts/{effort}", efforts::show);
    route.delete("/efforts/{effort}", efforts::destroy);
    route.post("/efforts/{effort}/advance", effort_advances::store);
    route.put("/efforts/{effort}/bump", effort_bumps::update);
    route.get("/efforts/{effort}/change", effort_changes::show);
    route.post("/efforts/{effort}/gate-runs", gate_runs::store);
    route.post("/efforts/{effort}/fixes", effort_fixes::store);
    route.post("/efforts/{effort}/merge", effort_merges::store);
    route.post("/efforts/{effort}/start", effort_starts::store);
    // Not `DELETE /efforts/{effort}`, which Ends an Effort: Deleting it is a step further.
    route.post("/efforts/{effort}/deletion", effort_deletions::store);
    route.post("/efforts/{effort}/retros", effort_retros::store);
    route.delete("/efforts/{effort}/error", effort_errors::destroy);
    route.get("/maps/{map}", maps::show);
    route.delete("/maps/{map}", maps::destroy);
    route.delete("/maps/{map}/error", map_errors::destroy);
    route.post("/decisions/{decision}/start", decision_starts::store);
    route.post("/decisions/{decision}/reopen", decision_reopens::store);

    route.put("/drafts/{draft}", drafts::update);
    route.get("/tickets/{ticket}/change", ticket_changes::show);

    route
        .fallback(async || laravel::abort(404))
        .without_middleware::<PreventRequestForgery>();
}
