//! What a Project declares about itself in its `.loom` folder.

use std::collections::HashMap;
use std::path::Path;

use serde::{Deserialize, Serialize};

use super::versioning::FileKind;
use super::{git, github};
use crate::models::Project;

#[derive(Debug, Clone, Serialize)]
pub struct ProjectConfig {
    /// Whether the Project has a `.loom` folder at all.
    pub present: bool,
    /// What is wrong with the folder's files, if anything. The rest then holds the defaults.
    pub error: Option<String>,
    pub base_branch: String,
    pub parallel_tickets: i64,
    pub merge_method: String,
    /// Where Loom publishes the Project's Specs and Tickets.
    pub tracker: Tracker,
    /// How the Project's Efforts reach the Base branch.
    pub merge_via: MergeVia,
    /// Where the Local Tracker writes its files, relative to the repository.
    pub docs_folder: String,
    /// The Project's repository page on GitHub, when its `origin` is there.
    pub github_url: Option<String>,
    /// What a Folder Project's Snapshots hold, relative to its folder and tidied as
    /// [`tidy_paths`] does; empty means everything.
    pub snapshot_paths: Vec<String>,
    /// Gitignore-style patterns a Folder Project's Snapshots leave out.
    pub ignore: Vec<String>,
    #[serde(skip)]
    stages: HashMap<String, StageFile>,
    pub gates: Vec<Gate>,
    /// How the Project numbers its Releases; none when it doesn't cut Releases.
    pub versioning: Option<Versioning>,
    pub artifacts: Vec<Artifact>,
    /// How a Chat's Commits are written, as the folder declares it.
    pub commit: CommitSetup,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct CommitSetup {
    /// Instructions for the commit message; none follows the style of the recent history.
    pub style: Option<String>,
    /// The model that drafts the message; none is Haiku.
    pub model: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Tracker {
    Github,
    Local,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MergeVia {
    PullRequest,
    Local,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Versioning {
    pub scheme: String,
    /// Where the current Version is read: `tag`, or the path of one of the version files.
    pub source: String,
    /// How a Version is written as a tag, such as `v{version}`; none when Releases aren't tagged.
    pub tag: Option<String>,
    pub release_branch: String,
    /// The file Release notes are added to, if the Project keeps one.
    pub changelog: Option<String>,
    pub files: Vec<VersionFile>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct VersionFile {
    pub path: String,
    #[serde(skip)]
    pub kind: FileKind,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Artifact {
    pub name: String,
    pub run: String,
    /// The files the command builds, relative to the repository; `{version}` is the Release's Version.
    pub files: Vec<String>,
    pub timeout: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Gate {
    pub name: String,
    pub kind: String,
    pub when: String,
    pub run: String,
    pub timeout: String,
}

/// How one Stage's Sessions are started.
#[derive(Debug, Clone, PartialEq)]
pub struct StageSetup {
    pub skill: String,
    pub permission_mode: String,
    pub model: Option<String>,
    pub reasoning_level: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
struct ConfigFile {
    base_branch: Option<String>,
    parallel_tickets: Option<i64>,
    merge_method: Option<String>,
    tracker: Option<Tracker>,
    merge_via: Option<MergeVia>,
    docs_folder: Option<String>,
    #[serde(default)]
    stages: HashMap<String, StageFile>,
    versioning: Option<VersioningFile>,
    #[serde(default)]
    snapshot: SnapshotFile,
    #[serde(default)]
    ignore: Vec<String>,
    #[serde(default)]
    commit: CommitSetup,
}

#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
struct SnapshotFile {
    #[serde(default)]
    paths: Vec<String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
struct VersioningFile {
    scheme: Option<String>,
    source: Option<String>,
    tag: Option<String>,
    release_branch: Option<String>,
    changelog: Option<String>,
    #[serde(default)]
    files: Vec<VersionFileEntry>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct VersionFileEntry {
    path: String,
    kind: Option<String>,
    pattern: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct ArtifactFile {
    name: Option<String>,
    run: String,
    files: Vec<String>,
    timeout: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(deny_unknown_fields)]
struct StageFile {
    skill: Option<String>,
    permission_mode: Option<String>,
    model: Option<String>,
    reasoning_level: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct GateFile {
    name: Option<String>,
    kind: Option<String>,
    when: String,
    run: String,
    timeout: Option<String>,
}

const STAGES: [(&str, &str, &str); 14] = [
    ("diagnose", "loom:diagnosing-bugs", "auto"),
    ("grill", "loom:grill-with-docs", "default"),
    // An architecture Effort's Grill, which opens with an Architecture scan.
    ("scan", "loom:improve-codebase-architecture", "default"),
    ("spec", "loom:to-spec", "default"),
    ("tickets", "loom:to-tickets", "default"),
    ("implement", "loom:implement", "auto"),
    ("review", "loom:code-review", "default"),
    ("fix", "loom:implement", "auto"),
    ("pr", "loom:pr", "default"),
    ("chart", "loom:wayfinder", "default"),
    ("decision", "loom:wayfinder", "default"),
    ("hand_off", "loom:to-efforts", "default"),
    ("triage", "loom:triage", "default"),
    // Looks back and changes nothing.
    ("retro", "loom:retro", "plan"),
];

/// A Stage's setup where no Project declares one, as for a Retro on a Chat with no Project.
pub fn default_stage(stage: &str) -> StageSetup {
    ProjectConfig::defaults(FOLDER_BRANCH, None).stage(stage)
}

impl ProjectConfig {
    pub fn stage(&self, stage: &str) -> StageSetup {
        let (_, skill, permission_mode) = STAGES
            .into_iter()
            .find(|(name, ..)| *name == stage)
            .unwrap_or(("", "", "default"));
        let declared = self.stages.get(stage).cloned().unwrap_or_default();

        StageSetup {
            skill: declared.skill.unwrap_or_else(|| skill.to_owned()),
            permission_mode: declared.permission_mode.unwrap_or_else(|| permission_mode.to_owned()),
            model: declared.model,
            reasoning_level: declared.reasoning_level,
        }
    }

    /// A Decision's Session: an AFK one runs in auto mode, since nobody is there to approve its
    /// edits, unless the Project declares the Decision Stage's permission mode itself.
    pub fn decision_stage(&self, hitl: bool) -> StageSetup {
        let mut setup = self.stage("decision");
        let declares_mode = self
            .stages
            .get("decision")
            .is_some_and(|declared| declared.permission_mode.is_some());

        if !hitl && !declares_mode {
            setup.permission_mode = "auto".to_owned();
        }

        setup
    }

    pub fn gates_for(&self, when: &str) -> Vec<Gate> {
        self.gates.iter().filter(|gate| gate.when == when).cloned().collect()
    }

    /// The defaults follow the Project's `origin`: GitHub's issues and pull requests when it is
    /// there, and Loom's own local ways otherwise, as for every Folder Project.
    fn defaults(default_branch: &str, github_url: Option<String>) -> Self {
        let (tracker, merge_via) = match github_url {
            Some(_) => (Tracker::Github, MergeVia::PullRequest),
            None => (Tracker::Local, MergeVia::Local),
        };

        Self {
            present: false,
            error: None,
            base_branch: default_branch.to_owned(),
            parallel_tickets: 3,
            merge_method: "merge".to_owned(),
            tracker,
            merge_via,
            docs_folder: "docs/efforts".to_owned(),
            github_url,
            snapshot_paths: Vec::new(),
            ignore: Vec::new(),
            stages: HashMap::new(),
            gates: Vec::new(),
            versioning: None,
            artifacts: Vec::new(),
            commit: CommitSetup::default(),
        }
    }

    fn from_file(
        file: ConfigFile,
        default_branch: &str,
        github_url: Option<String>,
        folder: bool,
        gates: Vec<Gate>,
        artifacts: Vec<Artifact>,
    ) -> Self {
        let defaults = Self::defaults(default_branch, github_url);
        let on_github = defaults.github_url.is_some();
        let mut impossible = Vec::new();
        let tracker = match file.tracker {
            Some(Tracker::Github) if !on_github => {
                impossible.push("tracker is github");
                defaults.tracker
            }
            tracker => tracker.unwrap_or(defaults.tracker),
        };
        let merge_via = match file.merge_via {
            Some(MergeVia::PullRequest) if !on_github => {
                impossible.push("merge_via is pull_request");
                defaults.merge_via
            }
            merge_via => merge_via.unwrap_or(defaults.merge_via),
        };
        let error = (!impossible.is_empty()).then(|| {
            let reason = if folder {
                "a Folder Project always uses the Local Tracker and local merge"
            } else {
                "the Project's origin isn't on GitHub"
            };

            format!(
                ".loom/config.yaml: {}, but {reason}, so Loom uses the defaults instead",
                impossible.join(" and ")
            )
        });
        let base_branch = file.base_branch.unwrap_or(defaults.base_branch);
        let versioning = file
            .versioning
            .filter(|versioning| versioning.scheme.as_deref() != Some("off"))
            .map(|versioning| Versioning {
                scheme: versioning.scheme.unwrap_or_else(|| "semver".to_owned()),
                source: versioning.source.unwrap_or_else(|| "tag".to_owned()),
                tag: match versioning.tag.as_deref() {
                    Some("none") => None,
                    Some(tag) => Some(tag.to_owned()),
                    None => Some("v{version}".to_owned()),
                },
                release_branch: versioning.release_branch.unwrap_or_else(|| base_branch.clone()),
                changelog: versioning.changelog,
                files: versioning
                    .files
                    .into_iter()
                    .filter_map(|entry| {
                        Some(VersionFile {
                            kind: file_kind(&entry).ok()?,
                            path: entry.path,
                        })
                    })
                    .collect(),
            });

        Self {
            present: true,
            parallel_tickets: file.parallel_tickets.unwrap_or(3).clamp(1, 12),
            error,
            merge_method: file.merge_method.unwrap_or(defaults.merge_method),
            tracker,
            merge_via,
            docs_folder: file
                .docs_folder
                .map_or(defaults.docs_folder, |folder| tidy_paths(&[folder]).concat()),
            snapshot_paths: tidy_paths(&file.snapshot.paths),
            ignore: file.ignore,
            commit: CommitSetup {
                style: file.commit.style.filter(|style| !style.trim().is_empty()),
                model: file.commit.model.filter(|model| !model.trim().is_empty()),
            },
            stages: file.stages,
            base_branch,
            gates,
            versioning,
            artifacts,
            ..defaults
        }
    }
}

/// The branch Loom's own repository for a Folder Project keeps its Snapshots on, unless the
/// Project names another Base branch.
pub const FOLDER_BRANCH: &str = "main";

/// Reads the Project's `.loom` folder from its main checkout, or a Folder Project's folder, so an
/// Effort can't loosen the Gates it has to pass. A Project without the folder, or with a broken
/// one, gets the defaults. A Folder Project has no `origin`, so its defaults are Loom's local ways.
pub async fn load(project: &Project) -> ProjectConfig {
    let folder = Path::new(&project.path).join(".loom");
    let (default_branch, github_url) = if project.is_folder() {
        (FOLDER_BRANCH.to_owned(), None)
    } else {
        (
            git::default_branch(&project.path).await,
            github::repository_url(&project.path).await,
        )
    };

    if !folder.is_dir() {
        return ProjectConfig::defaults(&default_branch, github_url);
    }

    match read(&folder).await {
        Ok((file, gates, artifacts)) => {
            ProjectConfig::from_file(file, &default_branch, github_url, project.is_folder(), gates, artifacts)
        }
        Err(error) => ProjectConfig {
            present: true,
            error: Some(error),
            ..ProjectConfig::defaults(&default_branch, github_url)
        },
    }
}

/// Whether a path, relative to the Project's folder, names a place inside it on any platform.
pub fn names_a_path_inside(path: &str) -> bool {
    !path.trim().is_empty()
        && !path.starts_with(['/', '\\'])
        && !path.contains(':')
        && !path.split(['/', '\\']).any(|part| part == "..")
}

/// Paths relative to the Project's folder, written the way Loom keeps them: with forward slashes,
/// and without leading or trailing ones, a `.`, or doubles.
pub fn tidy_paths(paths: &[String]) -> Vec<String> {
    let mut tidied: Vec<String> = Vec::new();

    for path in paths {
        let path = path
            .split(['/', '\\'])
            .filter(|part| !part.is_empty() && *part != ".")
            .collect::<Vec<_>>()
            .join("/");

        if !path.is_empty() && !tidied.contains(&path) {
            tidied.push(path);
        }
    }

    tidied
}

/// The `ignore` patterns a folder's `.loom/config.yaml` declares; none when it can't be read.
pub async fn ignore_patterns(folder: &Path) -> Vec<String> {
    let Ok(text) = tokio::fs::read_to_string(folder.join(".loom").join("config.yaml")).await else {
        return Vec::new();
    };

    parse_config(&text).map(|file| file.ignore).unwrap_or_default()
}

/// Writes `snapshot.paths` into a folder's `.loom/config.yaml`, tidied, creating the file if needed
/// and keeping the rest of it, comments included. No paths means everything.
pub async fn write_snapshot_paths(folder: &Path, paths: &[String]) -> std::io::Result<()> {
    let mut block = String::from("snapshot:\n");

    if paths.is_empty() {
        block.push_str("  paths: []\n");
    } else {
        block.push_str("  paths:\n");
        for path in tidy_paths(paths) {
            block.push_str(&format!("    - {}\n", quoted(&path)));
        }
    }

    write_block(folder, "snapshot", Some(&block)).await
}

/// Writes the `commit` block into a folder's `.loom/config.yaml` the same way, or takes it out when
/// it declares nothing.
pub async fn write_commit(folder: &Path, commit: &CommitSetup) -> std::io::Result<()> {
    let mut block = String::from("commit:\n");

    if let Some(style) = commit
        .style
        .as_deref()
        .map(str::trim_end)
        .filter(|style| !style.trim().is_empty())
    {
        // The indentation indicator keeps a style whose first line is indented as it is.
        block.push_str("  style: |2-\n");
        for line in style.trim_start_matches(['\r', '\n']).lines() {
            block.push_str(format!("    {line}").trim_end());
            block.push('\n');
        }
    }

    if let Some(model) = commit.model.as_deref().map(str::trim).filter(|model| !model.is_empty()) {
        block.push_str(&format!("  model: {}\n", quoted(model)));
    }

    let declared = block != "commit:\n";

    write_block(folder, "commit", declared.then_some(block.as_str())).await
}

fn quoted(text: &str) -> String {
    format!("'{}'", text.replace('\'', "''"))
}

async fn write_block(folder: &Path, name: &str, block: Option<&str>) -> std::io::Result<()> {
    let loom = folder.join(".loom");
    let file = loom.join("config.yaml");
    let text = match tokio::fs::read_to_string(&file).await {
        Ok(text) => text,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(error) => return Err(error),
    };

    tokio::fs::create_dir_all(&loom).await?;
    tokio::fs::write(&file, with_block(&text, name, block)).await
}

/// Replaces the top-level block called `name`, or adds it; without a block, takes it out. The rest
/// of the file, comments included, stays as it is.
fn with_block(text: &str, name: &str, block: Option<&str>) -> String {
    let lines: Vec<&str> = text.lines().collect();
    let key = format!("{name}:");
    let Some(start) = lines.iter().position(|line| line.starts_with(&key)) else {
        let Some(block) = block else {
            return text.to_owned();
        };
        let mut text = text.to_owned();
        if !text.is_empty() && !text.ends_with('\n') {
            text.push('\n');
        }

        return text + block;
    };
    let end = lines[start + 1..]
        .iter()
        .position(|line| !line.trim().is_empty() && !line.starts_with([' ', '\t']))
        .map_or(lines.len(), |offset| start + 1 + offset);

    let mut rewritten = String::new();
    for line in &lines[..start] {
        rewritten.push_str(line);
        rewritten.push('\n');
    }
    rewritten.push_str(block.unwrap_or_default());
    for line in &lines[end..] {
        rewritten.push_str(line);
        rewritten.push('\n');
    }

    rewritten
}

async fn read(folder: &Path) -> Result<(ConfigFile, Vec<Gate>, Vec<Artifact>), String> {
    let config_path = folder.join("config.yaml");

    let file = match tokio::fs::read_to_string(&config_path).await {
        Ok(text) => parse_config(&text).map_err(|error| format!(".loom/config.yaml: {error}"))?,
        Err(_) => ConfigFile::default(),
    };

    let mut gates = read_folder(folder, "gates", parse_gate).await?;
    gates.sort_by(|left, right| left.name.cmp(&right.name));
    let mut artifacts = read_folder(folder, "artifacts", parse_artifact).await?;
    artifacts.sort_by(|left, right| left.name.cmp(&right.name));

    Ok((file, gates, artifacts))
}

/// Parses each YAML file in a folder of `.loom`, named after its file unless it names itself.
async fn read_folder<T>(
    folder: &Path,
    name: &str,
    parse: fn(&str, &str) -> Result<T, String>,
) -> Result<Vec<T>, String> {
    let mut parsed = Vec::new();
    let Ok(mut entries) = tokio::fs::read_dir(folder.join(name)).await else {
        return Ok(parsed);
    };

    while let Ok(Some(entry)) = entries.next_entry().await {
        let path = entry.path();
        let is_yaml = path
            .extension()
            .is_some_and(|extension| extension == "yaml" || extension == "yml");

        if !is_yaml {
            continue;
        }

        let stem = path
            .file_stem()
            .and_then(|stem| stem.to_str())
            .unwrap_or(name)
            .to_owned();
        let shown = format!(
            ".loom/{name}/{}",
            path.file_name().and_then(|name| name.to_str()).unwrap_or_default()
        );
        let text = tokio::fs::read_to_string(&path)
            .await
            .map_err(|error| format!("{shown}: {error}"))?;

        parsed.push(parse(&stem, &text).map_err(|error| format!("{shown}: {error}"))?);
    }

    Ok(parsed)
}

fn parse_config(text: &str) -> Result<ConfigFile, String> {
    if text.trim().is_empty() {
        return Ok(ConfigFile::default());
    }

    let file: ConfigFile = serde_saphyr::from_str(text).map_err(|error| error.to_string())?;

    if let Some(folder) = &file.docs_folder
        && !names_a_path_inside(folder)
    {
        return Err(format!(
            "docs_folder is `{folder}`, but must be a folder inside the repository"
        ));
    }

    for path in &file.snapshot.paths {
        if !names_a_path_inside(path) {
            return Err(format!(
                "snapshot.paths has `{path}`, but must only name paths inside the Project's folder"
            ));
        }
    }

    if let Some(method) = &file.merge_method
        && !["merge", "squash", "rebase"].contains(&method.as_str())
    {
        return Err(format!(
            "merge_method is `{method}`, but must be merge, squash or rebase"
        ));
    }

    for (stage, setup) in &file.stages {
        if !STAGES.iter().any(|(name, ..)| name == stage) {
            return Err(format!("`{stage}` is not a Stage Loom starts Sessions for"));
        }

        if let Some(mode) = &setup.permission_mode
            && !crate::models::session::PERMISSION_MODES.contains(&mode.as_str())
        {
            return Err(format!(
                "stages.{stage}.permission_mode is `{mode}`, which Loom doesn't offer"
            ));
        }

        if let Some(level) = &setup.reasoning_level
            && !crate::models::session::REASONING_LEVELS.contains(&level.as_str())
        {
            return Err(format!(
                "stages.{stage}.reasoning_level is `{level}`, but must be low, medium, high, xhigh or max"
            ));
        }
    }

    if let Some(versioning) = &file.versioning {
        check_versioning(versioning)?;
    }

    Ok(file)
}

fn check_versioning(versioning: &VersioningFile) -> Result<(), String> {
    let scheme = versioning.scheme.as_deref().unwrap_or("semver");

    if scheme == "off" {
        return Ok(());
    }

    if scheme != "semver" {
        return Err(format!(
            "versioning.scheme is `{scheme}`, but the only scheme Loom follows yet is semver (or off)"
        ));
    }

    for entry in &versioning.files {
        file_kind(entry).map_err(|error| format!("versioning.files `{}`: {error}", entry.path))?;
    }

    let source = versioning.source.as_deref().unwrap_or("tag");

    if source != "tag" && !versioning.files.iter().any(|entry| entry.path == source) {
        return Err(format!(
            "versioning.source is `{source}`, which is neither tag nor one of versioning.files"
        ));
    }

    match versioning.tag.as_deref() {
        Some("none") if source == "tag" => Err(
            "versioning.tag is none, so the Version can't be read from tags: name a version file as versioning.source"
                .to_owned(),
        ),
        Some(tag) if tag != "none" && !tag.contains("{version}") => {
            Err(format!("versioning.tag is `{tag}`, but must contain {{version}}"))
        }
        _ => Ok(()),
    }
}

fn file_kind(entry: &VersionFileEntry) -> Result<FileKind, String> {
    match (entry.kind.as_deref(), &entry.pattern) {
        (Some("cargo"), None) => Ok(FileKind::Cargo),
        (Some("npm"), None) => Ok(FileKind::Npm),
        (Some("pyproject"), None) => Ok(FileKind::Pyproject),
        (None, Some(pattern)) => {
            regex::Regex::new(pattern).map_err(|error| format!("the pattern is not a regex: {error}"))?;

            Ok(FileKind::Pattern(pattern.clone()))
        }
        (Some(kind), None) => Err(format!("kind is `{kind}`, but must be cargo, npm or pyproject")),
        _ => Err("give it either a kind or a pattern".to_owned()),
    }
}

fn parse_artifact(file_stem: &str, text: &str) -> Result<Artifact, String> {
    let file: ArtifactFile = serde_saphyr::from_str(text).map_err(|error| error.to_string())?;

    if file.run.trim().is_empty() {
        return Err("run is empty".to_owned());
    }

    if file.files.is_empty() {
        return Err("files is empty: name what the command builds".to_owned());
    }

    let timeout = file.timeout.unwrap_or_else(|| "30m".to_owned());
    timeout_seconds(&timeout).ok_or_else(|| format!("timeout is `{timeout}`, but must look like 90s, 10m or 1h"))?;

    Ok(Artifact {
        name: file.name.unwrap_or_else(|| file_stem.to_owned()),
        run: file.run,
        files: file.files,
        timeout,
    })
}

fn parse_gate(file_stem: &str, text: &str) -> Result<Gate, String> {
    let file: GateFile = serde_saphyr::from_str(text).map_err(|error| error.to_string())?;
    let kind = file.kind.unwrap_or_else(|| "command".to_owned());

    if kind != "command" {
        return Err(format!(
            "kind is `{kind}`, but the only kind of Gate Loom can run yet is command"
        ));
    }

    if !["ticket", "merge", "release"].contains(&file.when.as_str()) {
        return Err(format!("when is `{}`, but must be ticket, merge or release", file.when));
    }

    if file.run.trim().is_empty() {
        return Err("run is empty".to_owned());
    }

    let timeout = file.timeout.unwrap_or_else(|| "10m".to_owned());
    timeout_seconds(&timeout).ok_or_else(|| format!("timeout is `{timeout}`, but must look like 90s, 10m or 1h"))?;

    Ok(Gate {
        name: file.name.unwrap_or_else(|| file_stem.to_owned()),
        kind,
        when: file.when,
        run: file.run,
        timeout,
    })
}

pub fn timeout_seconds(timeout: &str) -> Option<i64> {
    let timeout = timeout.trim();
    let (number, unit) = timeout.split_at(timeout.len().checked_sub(1)?);
    let number: i64 = number.trim().parse().ok().filter(|number| *number > 0)?;

    match unit {
        "s" => Some(number),
        "m" => Some(number * 60),
        "h" => Some(number * 3600),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::factory::versioning::FileKind;

    fn commit_block(commit: &CommitSetup) -> String {
        let folder = std::env::temp_dir().join(format!("loom-commit-config-{}", laravel::str::random(8)));
        std::fs::create_dir_all(folder.join(".loom")).unwrap();
        std::fs::write(
            folder.join(".loom/config.yaml"),
            "# Loom on this repo.\nbase_branch: dev\ncommit:\n  model: 'sonnet'\nignore:\n  - build\n",
        )
        .unwrap();

        tokio::runtime::Builder::new_current_thread()
            .build()
            .unwrap()
            .block_on(write_commit(&folder, commit))
            .unwrap();

        std::fs::read_to_string(folder.join(".loom/config.yaml")).unwrap()
    }

    #[test]
    fn a_commit_style_written_to_the_file_reads_back_as_it_was() {
        let commit = CommitSetup {
            style: Some(
                "  ABC-123: subject, from the branch name\n\nBody says why, with 'quotes': and # signs.".into(),
            ),
            model: Some("haiku".into()),
        };

        let text = commit_block(&commit);
        let file = parse_config(&text).unwrap();

        assert_eq!(file.commit, commit);
        assert!(text.starts_with("# Loom on this repo.\nbase_branch: dev\n"));
        assert_eq!(file.ignore, ["build"]);
    }

    #[test]
    fn a_commit_block_that_declares_nothing_is_taken_out() {
        let text = commit_block(&CommitSetup::default());

        assert_eq!(text, "# Loom on this repo.\nbase_branch: dev\nignore:\n  - build\n");
    }

    #[test]
    fn a_gate_file_declares_a_command_and_when_it_runs() {
        let gate = parse_gate(
            "test",
            "kind: command\nwhen: merge\nrun: cargo test -- --skip slow\ntimeout: 15m\n",
        )
        .unwrap();

        assert_eq!(
            gate,
            Gate {
                name: "test".into(),
                kind: "command".into(),
                when: "merge".into(),
                run: "cargo test -- --skip slow".into(),
                timeout: "15m".into(),
            }
        );
    }

    #[test]
    fn a_gate_file_with_an_unknown_trigger_is_refused() {
        let error = parse_gate("test", "when: push\nrun: cargo test\n").unwrap_err();

        assert!(error.contains("must be ticket, merge or release"), "{error}");
    }

    #[test]
    fn a_gate_of_a_kind_loom_cannot_run_is_refused() {
        let error = parse_gate("judge", "kind: agent\nwhen: merge\nrun: review it\n").unwrap_err();

        assert!(error.contains("only kind of Gate"), "{error}");
    }

    #[test]
    fn the_config_file_overrides_a_stage() {
        let file = parse_config(
            "base_branch: dev\nparallel_tickets: 2\nstages:\n  implement:\n    permission_mode: acceptEdits\n",
        )
        .unwrap();

        assert_eq!(file.base_branch.as_deref(), Some("dev"));
        assert_eq!(file.stages["implement"].permission_mode.as_deref(), Some("acceptEdits"));
    }

    #[test]
    fn a_maps_charting_session_runs_the_wayfinder_skill_by_default_and_can_be_overridden() {
        let chart = config_from("").stage("chart");

        assert_eq!(chart.skill, "loom:wayfinder");
        assert_eq!(chart.permission_mode, "default");

        let chart = config_from(
            "stages:\n  chart:\n    skill: house:wayfinder\n    permission_mode: plan\n    model: sonnet\n    reasoning_level: max\n",
        )
        .stage("chart");

        assert_eq!(
            (
                chart.skill.as_str(),
                chart.permission_mode.as_str(),
                chart.model.as_deref(),
                chart.reasoning_level.as_deref()
            ),
            ("house:wayfinder", "plan", Some("sonnet"), Some("max"))
        );
        assert!(parse_config("stages:\n  chart:\n    permission_mode: yolo\n").is_err());
    }

    #[test]
    fn a_decisions_session_runs_the_wayfinder_skill_by_default_and_can_be_overridden() {
        let decision = config_from("").stage("decision");

        assert_eq!(decision.skill, "loom:wayfinder");
        assert_eq!(decision.permission_mode, "default");

        let decision = config_from(
            "stages:\n  decision:\n    skill: house:wayfinder\n    permission_mode: acceptEdits\n    model: opus\n    reasoning_level: high\n",
        )
        .stage("decision");

        assert_eq!(
            (
                decision.skill.as_str(),
                decision.permission_mode.as_str(),
                decision.model.as_deref(),
                decision.reasoning_level.as_deref()
            ),
            ("house:wayfinder", "acceptEdits", Some("opus"), Some("high"))
        );
        assert!(parse_config("stages:\n  decisions:\n    skill: x\n").is_err());
    }

    #[test]
    fn an_afk_decision_runs_in_auto_mode_unless_the_decision_stage_says_otherwise() {
        let config = config_from("");

        assert_eq!(config.decision_stage(false).permission_mode, "auto");
        assert_eq!(config.decision_stage(true).permission_mode, "default");

        let config = config_from("stages:\n  decision:\n    skill: house:wayfinder\n");

        assert_eq!(config.decision_stage(false).permission_mode, "auto");
        assert_eq!(config.decision_stage(false).skill, "house:wayfinder");

        let config = config_from("stages:\n  decision:\n    permission_mode: acceptEdits\n");

        assert_eq!(config.decision_stage(false).permission_mode, "acceptEdits");
        assert_eq!(config.decision_stage(true).permission_mode, "acceptEdits");
    }

    #[test]
    fn the_diagnose_stage_runs_the_diagnosing_bugs_skill_in_auto_by_default_and_can_be_overridden() {
        let diagnose = config_from("").stage("diagnose");

        assert_eq!(diagnose.skill, "loom:diagnosing-bugs");
        assert_eq!(diagnose.permission_mode, "auto");

        let diagnose = config_from(
            "stages:\n  diagnose:\n    skill: house:debugging\n    permission_mode: acceptEdits\n    model: opus\n    reasoning_level: high\n",
        )
        .stage("diagnose");

        assert_eq!(
            (
                diagnose.skill.as_str(),
                diagnose.permission_mode.as_str(),
                diagnose.model.as_deref(),
                diagnose.reasoning_level.as_deref()
            ),
            ("house:debugging", "acceptEdits", Some("opus"), Some("high"))
        );
        assert!(parse_config("stages:\n  diagnose:\n    reasoning_level: eleven\n").is_err());
        assert!(parse_config("stages:\n  diagnosis:\n    skill: x\n").is_err());
    }

    #[test]
    fn a_maps_hand_off_session_runs_the_to_efforts_skill_by_default_and_can_be_overridden() {
        let hand_off = config_from("").stage("hand_off");

        assert_eq!(hand_off.skill, "loom:to-efforts");
        assert_eq!(hand_off.permission_mode, "default");

        let hand_off = config_from(
            "stages:\n  hand_off:\n    skill: house:to-efforts\n    permission_mode: plan\n    model: opus\n    reasoning_level: high\n",
        )
        .stage("hand_off");

        assert_eq!(
            (
                hand_off.skill.as_str(),
                hand_off.permission_mode.as_str(),
                hand_off.model.as_deref(),
                hand_off.reasoning_level.as_deref()
            ),
            ("house:to-efforts", "plan", Some("opus"), Some("high"))
        );
        assert!(parse_config("stages:\n  handoff:\n    skill: x\n").is_err());
    }

    #[test]
    fn a_retro_runs_the_retro_skill_read_only_by_default_and_can_be_overridden() {
        let retro = config_from("").stage("retro");

        assert_eq!(retro.skill, "loom:retro");
        assert_eq!(retro.permission_mode, "plan");

        let retro = config_from("stages:\n  retro:\n    permission_mode: default\n").stage("retro");

        assert_eq!(retro.permission_mode, "default");
    }

    #[test]
    fn a_misspelt_key_is_an_error_rather_than_ignored() {
        assert!(parse_config("base_brnach: dev\n").is_err());
        assert!(parse_config("stages:\n  deploy:\n    skill: x\n").is_err());
    }

    #[test]
    fn timeouts_are_whole_seconds_minutes_or_hours() {
        assert_eq!(timeout_seconds("90s"), Some(90));
        assert_eq!(timeout_seconds("10m"), Some(600));
        assert_eq!(timeout_seconds("1h"), Some(3600));
        assert_eq!(timeout_seconds("10"), None);
        assert_eq!(timeout_seconds("0m"), None);
    }

    fn config_from(text: &str) -> ProjectConfig {
        config_with_origin(text, None)
    }

    fn config_with_origin(text: &str, github_url: Option<&str>) -> ProjectConfig {
        let file = parse_config(text).unwrap();

        ProjectConfig::from_file(
            file,
            "main",
            github_url.map(str::to_owned),
            false,
            Vec::new(),
            Vec::new(),
        )
    }

    const GITHUB: Option<&str> = Some("https://github.com/acme/widgets");

    #[test]
    fn the_tracker_merge_route_and_docs_folder_are_read_from_the_config() {
        let config = config_with_origin(
            "tracker: local\nmerge_via: pull_request\ndocs_folder: notes/work\n",
            GITHUB,
        );

        assert_eq!(config.tracker, Tracker::Local);
        assert_eq!(config.merge_via, MergeVia::PullRequest);
        assert_eq!(config.docs_folder, "notes/work");
        assert_eq!(config.error, None);
    }

    #[test]
    fn an_unknown_tracker_merge_route_or_docs_folder_is_an_error() {
        assert!(parse_config("tracker: jira\n").is_err());
        assert!(parse_config("tracker: GitHub\n").is_err());
        assert!(parse_config("merge_via: merge_request\n").is_err());
        assert!(parse_config("docs_folder: ../elsewhere\n").is_err());
        assert!(parse_config("docs_foldr: docs\n").is_err());
    }

    #[test]
    fn snapshot_paths_and_ignore_patterns_are_read_and_must_stay_inside_the_folder() {
        let config = config_from("snapshot:\n  paths: [src, tools/build]\nignore: [node_modules/, '*.obj']\n");

        assert_eq!(config.snapshot_paths, vec!["src", "tools/build"]);
        let tidied = config_from("snapshot:\n  paths: ['src\\app\\', ./tools//build, src/app]\ndocs_folder: notes/\n");
        assert_eq!(tidied.snapshot_paths, vec!["src/app", "tools/build"]);
        assert_eq!(tidied.docs_folder, "notes");
        assert_eq!(config.ignore, vec!["node_modules/", "*.obj"]);
        assert!(config_from("").snapshot_paths.is_empty());
        assert!(parse_config("snapshot:\n  paths: [../elsewhere]\n").is_err());
        assert!(parse_config("snapshot:\n  paths: ['']\n").is_err());
        assert!(parse_config("snapshot:\n  path: [src]\n").is_err());
    }

    #[test]
    fn the_tracker_and_merge_route_default_from_the_origin() {
        let on_github = config_with_origin("", GITHUB);
        assert_eq!(
            (on_github.tracker, on_github.merge_via),
            (Tracker::Github, MergeVia::PullRequest)
        );
        assert_eq!(on_github.docs_folder, "docs/efforts");

        let elsewhere = config_from("");
        assert_eq!(
            (elsewhere.tracker, elsewhere.merge_via),
            (Tracker::Local, MergeVia::Local)
        );
    }

    #[test]
    fn github_settings_without_a_github_origin_are_reported_and_fall_back() {
        let config = config_from("tracker: github\nmerge_via: pull_request\nbase_branch: dev\n");

        assert_eq!((config.tracker, config.merge_via), (Tracker::Local, MergeVia::Local));
        assert_eq!(config.base_branch, "dev");
        let error = config.error.unwrap();
        assert!(
            error.contains("tracker is github and merge_via is pull_request"),
            "{error}"
        );
    }

    #[test]
    fn a_project_versions_its_releases_only_when_it_says_so() {
        let config = config_from(
            "base_branch: dev
",
        );
        assert!(config.versioning.is_none());

        let config = config_from(
            "versioning:
  scheme: off
",
        );
        assert!(config.versioning.is_none());
    }

    #[test]
    fn versioning_defaults_to_semver_tags_on_the_base_branch() {
        let config = config_from(
            "base_branch: dev
versioning:
  files:
    - path: Cargo.toml
      kind: cargo
",
        );
        let versioning = config.versioning.unwrap();

        assert_eq!(versioning.scheme, "semver");
        assert_eq!(versioning.source, "tag");
        assert_eq!(versioning.tag.as_deref(), Some("v{version}"));
        assert_eq!(versioning.release_branch, "dev");
        assert_eq!(versioning.changelog, None);
        assert_eq!(versioning.files[0].path, "Cargo.toml");
        assert_eq!(versioning.files[0].kind, FileKind::Cargo);
    }

    #[test]
    fn versioning_names_its_source_tags_branch_changelog_and_files() {
        let config = config_from(
            "versioning:
  source: version.py
  tag: none
  release_branch: main
  changelog: CHANGELOG.md
  files:
    - path: version.py
      pattern: \"VERSION = '(.*)'\"
",
        );
        let versioning = config.versioning.unwrap();

        assert_eq!(versioning.source, "version.py");
        assert_eq!(versioning.tag, None);
        assert_eq!(versioning.release_branch, "main");
        assert_eq!(versioning.changelog.as_deref(), Some("CHANGELOG.md"));
        assert_eq!(versioning.files[0].kind, FileKind::Pattern("VERSION = '(.*)'".into()));
    }

    #[test]
    fn a_versioning_block_loom_cannot_follow_is_refused() {
        let refused = |text: &str, expected: &str| {
            let error = parse_config(text).unwrap_err();
            assert!(error.contains(expected), "{error}");
        };

        refused(
            "versioning:
  scheme: calver
",
            "scheme",
        );
        refused(
            "versioning:
  files:
    - path: a.txt
",
            "kind or a pattern",
        );
        refused(
            "versioning:
  files:
    - path: a.gradle
      kind: gradle
",
            "kind",
        );
        refused(
            "versioning:
  files:
    - path: a.txt
      pattern: \"(\"
",
            "pattern",
        );
        refused(
            "versioning:
  source: VERSION
",
            "VERSION",
        );
        refused(
            "versioning:
  tag: latest
",
            "{version}",
        );
        refused(
            "versioning:
  tag: none
",
            "source",
        );
    }

    #[test]
    fn a_release_gate_runs_before_a_release_is_tagged() {
        let gate = parse_gate(
            "package",
            "when: release
run: cargo package
",
        )
        .unwrap();

        assert_eq!(gate.when, "release");
    }

    #[test]
    fn an_artifact_file_declares_a_command_and_the_files_it_builds() {
        let artifact = parse_artifact(
            "windows",
            "run: cargo build --release
files:
  - target/release/loom-{version}.exe
",
        )
        .unwrap();

        assert_eq!(artifact.name, "windows");
        assert_eq!(artifact.files, vec!["target/release/loom-{version}.exe".to_owned()]);
        assert_eq!(artifact.timeout, "30m");
        assert!(
            parse_artifact(
                "empty",
                "run: make
files: []
"
            )
            .is_err()
        );
    }
}
