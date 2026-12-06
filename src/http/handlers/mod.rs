pub mod bug_report_projects;
pub mod chats;
pub mod current_profiles;
pub mod decision_reopens;
pub mod decision_starts;
pub mod defender_exclusions;
pub mod drafts;
pub mod effort_advances;
pub mod effort_bumps;
pub mod effort_changes;
pub mod effort_deletions;
pub mod effort_errors;
pub mod effort_fixes;
pub mod effort_merges;
pub mod effort_retros;
pub mod effort_starts;
pub mod efforts;
pub mod events;
pub mod folders;
pub mod gate_runs;
pub mod home;
pub mod issue_labels;
pub mod issues;
pub mod map_errors;
pub mod maps;
pub mod mcp;
pub mod profile_logins;
pub mod profiles;
pub mod project_commit_setups;
pub mod project_pulls;
pub mod project_snapshot_paths;
pub mod projects;
pub mod release_approvals;
pub mod release_retries;
pub mod releases;
pub mod session_changes;
pub mod session_commit_messages;
pub mod session_commits;
pub mod session_events;
pub mod session_interrupts;
pub mod session_messages;
pub mod session_models;
pub mod session_modes;
pub mod session_pulls;
pub mod session_pushes;
pub mod session_retros;
pub mod sessions;
pub mod settings;
pub mod settings_github_tokens;
pub mod settings_passwords;
pub mod shutdowns;
pub mod sign_ins;
pub mod snapshot_folders;
pub mod ticket_changes;
pub mod triages;
pub mod update_installations;
pub mod user_password_resets;
pub mod user_restorations;
pub mod users;
pub mod waiting_points;

use laravel::inertia;
use laravel::prelude::*;

/// Sends the user back to the page they acted on. An action Loom refused becomes a message on
/// that page rather than an error page.
pub fn back(outcome: laravel::Result<()>) -> laravel::Result<Redirect> {
    if let Err(error) = outcome {
        inertia::flash("error", error.to_string())?;
    }

    Ok(Redirect::back())
}

/// Sends the user back to the page they acted on, or to `elsewhere` when that page was one of
/// `gone` or below one, which no longer exist.
pub fn away_from(request: &Request, gone: &[String], elsewhere: &str) -> Redirect {
    let from = request.header("referer").map(path_of).unwrap_or_default();
    let was_gone = gone.iter().any(|page| {
        from.strip_prefix(page.as_str())
            .is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
    });

    if was_gone {
        Redirect::to(elsewhere)
    } else {
        Redirect::back()
    }
}

/// A URL's path, without its origin, query or fragment.
fn path_of(url: &str) -> &str {
    let path = match url.split_once("://") {
        Some((_, rest)) => rest.find('/').map_or("/", |start| &rest[start..]),
        None => url,
    };

    path.split(['?', '#']).next().unwrap_or(path)
}
