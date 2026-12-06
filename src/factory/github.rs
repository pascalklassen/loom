//! Everything Loom does on GitHub, through the `gh` CLI. Agents never run these.

use laravel::prelude::*;
use laravel::process::Process;
use serde::{Deserialize, Serialize};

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

fn gh_process(arguments: &[&str]) -> Process {
    let config = laravel::config();
    let loom = config.section::<crate::config::loom::Loom>();
    let command: Vec<&str> = std::iter::once(loom.gh_bin.as_str())
        .chain(loom.gh_script.as_deref())
        .chain(arguments.iter().copied())
        .collect();

    Process::new(command).timeout(2.minutes())
}

async fn gh(cwd: &str, arguments: &[&str], input: Option<&str>) -> laravel::Result<String> {
    let mut process = gh_process(arguments).path(cwd);

    if let Some(input) = input {
        process = process.input(input.to_owned());
    }

    let result = process.run().await?.ensure_successful()?;

    Ok(result.output().trim().to_owned())
}

/// The GitHub login `token` belongs to, or `None` when GitHub refuses it.
pub async fn token_login(token: &str) -> laravel::Result<Option<String>> {
    #[derive(Deserialize)]
    struct GitHubUser {
        login: String,
    }

    let result = gh_process(&["api", "user"]).env("GH_TOKEN", token).run().await?;

    if !result.successful() {
        return Ok(None);
    }

    let user: GitHubUser = serde_json::from_str(result.output().trim())?;

    Ok(Some(user.login))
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
    create_labelled_issue(cwd, title, body, &[]).await
}

/// Creates an issue carrying `labels`, which must exist in the repository.
pub async fn create_labelled_issue(cwd: &str, title: &str, body: &str, labels: &[&str]) -> laravel::Result<i64> {
    let mut arguments = vec!["issue", "create", "--title", title, "--body-file", "-"];

    for label in labels {
        arguments.extend(["--label", label]);
    }

    let url = gh(cwd, &arguments, Some(body)).await?;

    created_number(&url)
}

/// An issue as `gh` reads it, with its labels and comments.
#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct Issue {
    pub number: i64,
    pub title: String,
    #[serde(default)]
    pub body: String,
    pub url: String,
    #[serde(rename = "createdAt")]
    pub created_at: String,
    #[serde(default)]
    pub labels: Vec<Label>,
    pub author: Option<Author>,
    #[serde(default)]
    pub comments: Vec<Comment>,
}

impl Issue {
    pub fn has_label(&self, name: &str) -> bool {
        self.labels.iter().any(|label| label.name == name)
    }
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct Label {
    pub name: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct Author {
    pub login: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct Comment {
    #[serde(default)]
    pub body: String,
    pub author: Option<Author>,
    #[serde(rename = "createdAt")]
    pub created_at: String,
}

const ISSUE_FIELDS: &str = "number,title,body,url,createdAt,labels,author,comments";

/// The repository's open issues, oldest first.
pub async fn open_issues(cwd: &str) -> laravel::Result<Vec<Issue>> {
    let listed = gh(
        cwd,
        &[
            "issue",
            "list",
            "--state",
            "open",
            "--limit",
            "500",
            "--json",
            ISSUE_FIELDS,
        ],
        None,
    )
    .await?;
    let mut issues: Vec<Issue> = serde_json::from_str(&listed)?;
    issues.sort_by_key(|issue| issue.number);

    Ok(issues)
}

pub async fn issue(cwd: &str, number: i64) -> laravel::Result<Issue> {
    let viewed = gh(
        cwd,
        &["issue", "view", &number.to_string(), "--json", ISSUE_FIELDS],
        None,
    )
    .await?;

    Ok(serde_json::from_str(&viewed)?)
}

/// The names of the repository's labels.
pub async fn label_names(cwd: &str) -> laravel::Result<Vec<String>> {
    let listed = gh(cwd, &["label", "list", "--limit", "500", "--json", "name"], None).await?;
    let labels: Vec<Label> = serde_json::from_str(&listed)?;

    Ok(labels.into_iter().map(|label| label.name).collect())
}

pub async fn create_label(cwd: &str, name: &str, color: &str, description: &str) -> laravel::Result<()> {
    gh(
        cwd,
        &["label", "create", name, "--color", color, "--description", description],
        None,
    )
    .await?;

    Ok(())
}

/// Adds `add` to the issue's labels and takes `remove` off it.
pub async fn edit_labels(cwd: &str, number: i64, add: &[&str], remove: &[&str]) -> laravel::Result<()> {
    let number = number.to_string();
    let add = add.join(",");
    let remove = remove.join(",");
    let mut arguments = vec!["issue", "edit", number.as_str()];

    if !add.is_empty() {
        arguments.extend(["--add-label", add.as_str()]);
    }

    if !remove.is_empty() {
        arguments.extend(["--remove-label", remove.as_str()]);
    }

    if arguments.len() > 3 {
        gh(cwd, &arguments, None).await?;
    }

    Ok(())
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
