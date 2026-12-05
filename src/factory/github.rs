//! Everything Loom does on GitHub, through the `gh` CLI. Agents never run these.

use laravel::prelude::*;
use laravel::process::Process;

use super::git;

/// The Project's repository page on GitHub, when its `origin` is there.
pub async fn repository_url(project_path: &str) -> Option<String> {
    let origin = git::output(project_path, &["remote", "get-url", "origin"]).await.ok()?;

    web_url(&origin)
}

fn web_url(origin: &str) -> Option<String> {
    let origin = origin.trim().trim_end_matches(".git");

    let path = origin
        .strip_prefix("git@github.com:")
        .or_else(|| origin.strip_prefix("https://github.com/"))
        .or_else(|| origin.strip_prefix("ssh://git@github.com/"))?;

    Some(format!("https://github.com/{path}"))
}

async fn gh(cwd: &str, arguments: &[&str], input: Option<&str>) -> laravel::Result<String> {
    let command: Vec<&str> = std::iter::once("gh").chain(arguments.iter().copied()).collect();
    let mut process = Process::new(command).path(cwd).timeout(2.minutes());

    if let Some(input) = input {
        process = process.input(input.to_owned());
    }

    let result = process.run().await?.ensure_successful()?;

    Ok(result.output().trim().to_owned())
}

/// The number at the end of the URL `gh` prints for what it created.
fn created_number(url: &str) -> laravel::Result<i64> {
    url.lines()
        .last()
        .and_then(|line| line.trim().rsplit('/').next())
        .and_then(|number| number.parse().ok())
        .ok_or_else(|| laravel::Error::msg(format!("`gh` didn't print the URL of what it created: {url}")))
}

pub async fn create_issue(cwd: &str, title: &str, body: &str) -> laravel::Result<i64> {
    let url = gh(
        cwd,
        &["issue", "create", "--title", title, "--body-file", "-"],
        Some(body),
    )
    .await?;

    created_number(&url)
}

/// Makes `child` a sub-issue of `parent`.
pub async fn add_sub_issue(cwd: &str, parent: i64, child: i64) -> laravel::Result<()> {
    let child_id = database_id(cwd, child).await?;
    let endpoint = format!("repos/{{owner}}/{{repo}}/issues/{parent}/sub_issues");

    gh(
        cwd,
        &[
            "api",
            "--method",
            "POST",
            &endpoint,
            "-F",
            &format!("sub_issue_id={child_id}"),
        ],
        None,
    )
    .await?;

    Ok(())
}

/// Records on GitHub that `blocker` blocks `issue`.
pub async fn add_blocker(cwd: &str, issue: i64, blocker: i64) -> laravel::Result<()> {
    let blocker_id = database_id(cwd, blocker).await?;
    let endpoint = format!("repos/{{owner}}/{{repo}}/issues/{issue}/dependencies/blocked_by");

    gh(
        cwd,
        &[
            "api",
            "--method",
            "POST",
            &endpoint,
            "-F",
            &format!("issue_id={blocker_id}"),
        ],
        None,
    )
    .await?;

    Ok(())
}

async fn database_id(cwd: &str, issue: i64) -> laravel::Result<String> {
    gh(
        cwd,
        &[
            "api",
            &format!("repos/{{owner}}/{{repo}}/issues/{issue}"),
            "--jq",
            ".id",
        ],
        None,
    )
    .await
}

pub async fn edit_issue_body(cwd: &str, issue: i64, body: &str) -> laravel::Result<()> {
    gh(
        cwd,
        &["issue", "edit", &issue.to_string(), "--body-file", "-"],
        Some(body),
    )
    .await?;

    Ok(())
}

pub async fn comment_on_issue(cwd: &str, issue: i64, body: &str) -> laravel::Result<()> {
    gh(
        cwd,
        &["issue", "comment", &issue.to_string(), "--body-file", "-"],
        Some(body),
    )
    .await?;

    Ok(())
}

pub async fn reopen_issue(cwd: &str, issue: i64) -> laravel::Result<()> {
    gh(cwd, &["issue", "reopen", &issue.to_string()], None).await?;

    Ok(())
}

pub async fn close_issue(cwd: &str, issue: i64) -> laravel::Result<()> {
    gh(cwd, &["issue", "close", &issue.to_string()], None).await?;

    Ok(())
}

/// Closes an issue whose work was given up.
pub async fn close_issue_not_planned(cwd: &str, issue: i64) -> laravel::Result<()> {
    gh(
        cwd,
        &["issue", "close", &issue.to_string(), "--reason", "not planned"],
        None,
    )
    .await?;

    Ok(())
}

pub async fn close_pull_request(cwd: &str, number: i64) -> laravel::Result<()> {
    gh(cwd, &["pr", "close", &number.to_string()], None).await?;

    Ok(())
}

pub async fn create_pull_request(
    cwd: &str,
    base: &str,
    head: &str,
    title: &str,
    body: &str,
) -> laravel::Result<(i64, String)> {
    let arguments = [
        "pr",
        "create",
        "--base",
        base,
        "--head",
        head,
        "--title",
        title,
        "--body-file",
        "-",
    ];
    let url = gh(cwd, &arguments, Some(body)).await?;
    let url = url.lines().last().unwrap_or_default().trim().to_owned();

    Ok((created_number(&url)?, url))
}

pub async fn merge_pull_request(cwd: &str, number: i64, method: &str) -> laravel::Result<()> {
    let method = match method {
        "squash" => "--squash",
        "rebase" => "--rebase",
        _ => "--merge",
    };

    gh(cwd, &["pr", "merge", &number.to_string(), method], None).await?;

    Ok(())
}

/// Publishes the tag as a GitHub release with its notes and files, and returns its page. It is
/// made as a draft first, so nobody sees it before every file is attached; a retry picks it up.
pub async fn publish_release(cwd: &str, tag: &str, notes: &str, files: &[String]) -> laravel::Result<String> {
    if gh(cwd, &["release", "view", tag], None).await.is_err() {
        gh(
            cwd,
            &[
                "release",
                "create",
                tag,
                "--draft",
                "--verify-tag",
                "--title",
                tag,
                "--notes-file",
                "-",
            ],
            Some(notes),
        )
        .await?;
    }

    if !files.is_empty() {
        let mut arguments = vec!["release", "upload", tag, "--clobber"];
        arguments.extend(files.iter().map(String::as_str));
        gh(cwd, &arguments, None).await?;
    }

    gh(cwd, &["release", "edit", tag, "--draft=false"], None).await?;

    gh(cwd, &["release", "view", tag, "--json", "url", "--jq", ".url"], None).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_github_origin_has_a_web_url_however_it_is_written() {
        let expected = Some("https://github.com/acme/widgets".to_owned());

        assert_eq!(web_url("git@github.com:acme/widgets.git"), expected);
        assert_eq!(web_url("https://github.com/acme/widgets.git\n"), expected);
        assert_eq!(web_url("ssh://git@github.com/acme/widgets"), expected);
        assert_eq!(web_url("git@gitlab.com:acme/widgets.git"), None);
    }

    #[test]
    fn the_number_of_what_gh_created_is_read_from_its_url() {
        assert_eq!(created_number("https://github.com/acme/widgets/issues/42").unwrap(), 42);
        assert_eq!(
            created_number("Creating pull request\nhttps://github.com/acme/widgets/pull/7\n").unwrap(),
            7
        );
        assert!(created_number("nothing useful").is_err());
    }
}
