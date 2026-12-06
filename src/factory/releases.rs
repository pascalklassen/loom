//! Cuts a Project's Releases: works out the next Version, writes the Release notes, makes the
//! version commit, runs the Release Gates, and pushes, tags and publishes it. Loom does all of it
//! itself (ADR 0002); the user only decides what goes out and approves the Draft.

use std::path::{Path, PathBuf};

use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::process::Process;
use serde::Serialize;

use super::github::Identity;
use super::project_config::{self, Artifact, MergeVia, ProjectConfig, Versioning, timeout_seconds};
use super::versioning::{self, Bump, FileKind, Version};
use super::{checkout, gates, git, github};
use crate::models::effort::stage;
use crate::models::release::state;
use crate::models::{Effort, Project, Release, User};
use crate::sessions::SessionHub;

/// The Release the Project would cut now, as far as Loom can tell.
#[derive(Debug, Clone, Serialize)]
pub struct Preview {
    /// The Version last released, or the one the files carry before the first Release.
    pub current: String,
    pub version: String,
    pub bump: &'static str,
    /// Whether `current` has gone out yet: until it has, the first Release takes it as it is.
    pub released_before: bool,
    pub efforts: Vec<PreviewEffort>,
    /// Why the Release can't be cut without the user picking a Bump or a Version, if it can't.
    pub blocked: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct PreviewEffort {
    pub id: i64,
    pub title: String,
    pub bump: Option<String>,
    /// Merged without a Bump, so it counts as a patch.
    pub unbumped: bool,
}

/// What the user asked for over the Bump the Efforts add up to.
#[derive(Debug, Clone, Copy, Default)]
pub struct Override {
    pub bump: Option<Bump>,
    pub version: Option<Version>,
}

/// Why the Project can't cut Releases at all, if it can't: they are published on GitHub, so only
/// a Project whose Efforts reach it through GitHub pull requests has them.
pub fn unavailable(config: &ProjectConfig) -> Option<&'static str> {
    (config.merge_via != MergeVia::PullRequest).then_some(
        "Releases are published on GitHub, so only a Project whose Efforts merge through GitHub pull requests can cut them.",
    )
}

fn refuse_unless_available(config: &ProjectConfig) -> laravel::Result<()> {
    if let Some(reason) = unavailable(config) {
        laravel::abort!(409, "{reason}");
    }

    Ok(())
}

/// The Project's Release that is still under way, if there is one. A removed User's Release holds
/// the Project back no longer, unless it is publishing right now: only its User may end it.
pub async fn open_release(project_id: i64) -> laravel::Result<Option<Release>> {
    let present = User::ids_not_removed().await?;

    Release::first_where(
        Release::project_id.eq(project_id)
            & Release::state.is_in(state::OPEN)
            & (Release::user_id.is_in(present) | Release::state.eq(state::PUBLISHING)),
    )
    .await
}

/// The Efforts merged since the Project's last Release, which the next one would carry.
async fn unreleased_efforts(project_id: i64) -> laravel::Result<Vec<Effort>> {
    Effort::query()
        .filter(
            Effort::project_id.eq(project_id)
                & Effort::stage.eq(stage::DONE)
                & Effort::release_id.is_null()
                & Effort::ended_at.is_null(),
        )
        .order_by(Effort::id.asc())
        .get()
        .await
}

fn effective_bump(effort: &Effort) -> Bump {
    effort.bump.as_deref().and_then(Bump::parse).unwrap_or(Bump::Patch)
}

pub async fn preview(project: &Project, config: &ProjectConfig, versioning: &Versioning) -> laravel::Result<Preview> {
    let efforts = unreleased_efforts(project.id).await?;
    preview_of(project, config, versioning, &efforts).await
}

async fn preview_of(
    project: &Project,
    config: &ProjectConfig,
    versioning: &Versioning,
    efforts: &[Effort],
) -> laravel::Result<Preview> {
    let (current, released_before) = current_version(project, config, versioning).await?;
    let bump = efforts.iter().map(effective_bump).max().unwrap_or(Bump::None);
    let (version, bump) = if released_before {
        (current.bumped(bump), bump)
    } else {
        (current, Bump::None)
    };
    let blocked = (released_before && bump == Bump::None).then(|| {
        if efforts.is_empty() {
            format!("Nothing has merged since {current}. Pick a Bump or a Version to cut a Release anyway.")
        } else {
            format!("Nothing merged since {current} moves the Version. Pick a Bump or a Version.")
        }
    });

    Ok(Preview {
        current: current.to_string(),
        version: version.to_string(),
        bump: bump.as_str(),
        released_before,
        efforts: efforts
            .iter()
            .map(|effort| PreviewEffort {
                id: effort.id,
                title: effort.spec_title.clone().unwrap_or_else(|| effort.title.clone()),
                bump: effort.bump.clone(),
                unbumped: effort.bump.is_none(),
            })
            .collect(),
        blocked,
    })
}

/// The Version the Project is at, and whether that Version has been released.
async fn current_version(
    project: &Project,
    config: &ProjectConfig,
    versioning: &Versioning,
) -> laravel::Result<(Version, bool)> {
    let tagged = match &versioning.tag {
        Some(format) => git::output(&project.path, &["tag", "--list"])
            .await?
            .lines()
            .filter_map(|tag| versioning::from_tag(format, tag.trim()))
            .max(),
        None => None,
    };

    if versioning.source == "tag"
        && let Some(version) = tagged
    {
        return Ok((version, true));
    }

    let base = git::base_ref(&project.path, &config.base_branch).await;
    let source = versioning
        .files
        .iter()
        .find(|file| versioning.source == "tag" || file.path == versioning.source);
    let in_files =
        match source {
            Some(file) => {
                let text = git::output(&project.path, &["show", &format!("{base}:{}", file.path)])
                    .await
                    .map_err(|_| laravel::Error::msg(format!("`{}` isn't on the Base branch", file.path)))?;
                let found = versioning::read(&file.kind, &text)
                    .ok_or_else(|| laravel::Error::msg(format!("`{}` carries no version", file.path)))?;

                Some(Version::parse(&found).ok_or_else(|| {
                    laravel::Error::msg(format!("`{}` carries `{found}`, which isn't SemVer", file.path))
                })?)
            }
            None => None,
        };
    let current = in_files.unwrap_or(Version {
        major: 0,
        minor: 1,
        patch: 0,
    });
    let published = Release::query()
        .filter(
            Release::project_id.eq(project.id)
                & Release::state.eq(state::PUBLISHED)
                & Release::version.eq(current.to_string()),
        )
        .count()
        .await?;

    Ok((current, tagged.is_some_and(|tagged| tagged >= current) || published > 0))
}

/// Why `version` can't follow the Project's current Version, if it can't.
pub fn refuse_version(preview: &Preview, version: Version) -> Option<String> {
    let current = Version::parse(&preview.current)?;
    let too_low = if preview.released_before {
        version <= current
    } else {
        version < current
    };

    too_low.then(|| format!("{version} doesn't come after {current}."))
}

/// Prepares the next Release as a Draft for the user to approve.
pub async fn cut(user: &User, project: &Project, wanted: Override) -> laravel::Result<Release> {
    let config = project_config::load(project).await;
    refuse_unless_available(&config)?;
    let Some(versioning) = config.versioning.clone() else {
        laravel::abort!(
            409,
            "This Project doesn't version its Releases: add `versioning` to .loom/config.yaml."
        );
    };

    if let Some(open) = open_release(project.id).await? {
        laravel::abort!(409, "Release {} is still under way.", open.version);
    }

    if git::run(&project.path, &["remote", "get-url", "origin"])
        .await
        .map_or(true, |result| result.failed())
    {
        laravel::abort!(409, "This Project has no `origin` remote to push a Release to.");
    }

    let _ = git::fetch(
        &Identity::of(user),
        &project.path,
        &["fetch", "--quiet", "--tags", "origin"],
    )
    .await;

    let efforts = unreleased_efforts(project.id).await?;
    let preview = preview_of(project, &config, &versioning, &efforts).await?;
    let (version, bump) = chosen(&preview, wanted)?;
    let tag = versioning
        .tag
        .as_deref()
        .map(|format| versioning::tag_for(format, version));

    let release = create!(Release {
        user_id: user.id,
        project_id: project.id,
        state: state::DRAFT,
        version: version.to_string(),
        bump: bump.as_str(),
        notes: notes(&efforts),
        tag: tag,
    })
    .await?;

    for effort in &efforts {
        update!(Effort::query().filter(Effort::id.eq(effort.id)) { release_id: release.id }).await?;
    }

    announce(&release).await?;

    Ok(release)
}

/// The Version and Bump of a Release, from what the Efforts add up to and what the user asked for.
fn chosen(preview: &Preview, wanted: Override) -> laravel::Result<(Version, Bump)> {
    let current = Version::parse(&preview.current).expect("Loom wrote it");

    let by_hand = wanted
        .version
        .map(|version| (version, Bump::between(current, version)))
        .or_else(|| wanted.bump.map(|bump| (current.bumped(bump), bump)));

    if let Some((version, bump)) = by_hand {
        if let Some(refusal) = refuse_version(preview, version) {
            laravel::abort!(409, "{refusal}");
        }

        return Ok((version, bump));
    }

    if let Some(blocked) = &preview.blocked {
        laravel::abort!(409, "{blocked}");
    }

    Ok((
        Version::parse(&preview.version).expect("Loom wrote it"),
        Bump::parse(preview.bump).unwrap_or(Bump::None),
    ))
}

/// The user's changes to a Draft: its notes, or its Version through a Bump or by hand.
pub async fn revise(mut release: Release, notes: Option<String>, wanted: Override) -> laravel::Result<()> {
    if release.state != state::DRAFT {
        laravel::abort!(409, "Only a Draft can be changed.");
    }

    let project = Project::find_or_fail(release.project_id).await?;

    if wanted.bump.is_some() || wanted.version.is_some() {
        let config = project_config::load(&project).await;
        let Some(versioning) = &config.versioning else {
            laravel::abort!(409, "This Project doesn't version its Releases any more.");
        };
        let efforts = efforts_of(release.id).await?;
        let preview = preview_of(&project, &config, versioning, &efforts).await?;
        let (version, bump) = chosen(&preview, wanted)?;

        update!(release {
            version: version.to_string(),
            bump: bump.as_str(),
            tag: versioning
                .tag
                .as_deref()
                .map(|format| versioning::tag_for(format, version))
        })
        .await?;
    }

    if let Some(notes) = notes {
        update!(release { notes: notes.trim() }).await?;
    }

    announce(&release).await
}

/// The user approved the Draft: Loom makes the version commit and takes it from there.
pub async fn approve(release: Release) -> laravel::Result<()> {
    refuse_while_busy(&release)?;

    if release.state != state::DRAFT {
        laravel::abort!(409, "This Release has already been approved.");
    }

    let project = Project::find_or_fail(release.project_id).await?;
    refuse_unless_available(&project_config::load(&project).await)?;

    publish(release.id, state::GATING).await
}

/// Runs a failed Release again, from the start unless it was already tagged.
pub async fn retry(release: Release) -> laravel::Result<()> {
    refuse_while_busy(&release)?;

    if release.state != state::FAILED {
        laravel::abort!(409, "Only a failed Release can be retried.");
    }

    let project = Project::find_or_fail(release.project_id).await?;
    refuse_unless_available(&project_config::load(&project).await)?;

    let from = if release.tagged {
        state::PUBLISHING
    } else {
        state::GATING
    };

    publish(release.id, from).await
}

/// Gives up a Release that hasn't gone out. Its Efforts wait for the next one.
pub async fn end(mut release: Release) -> laravel::Result<()> {
    refuse_while_busy(&release)?;

    if release.tagged {
        laravel::abort!(409, "This Release is already public, so it can only be retried.");
    }

    if release.state != state::DRAFT && release.state != state::FAILED {
        laravel::abort!(409, "Only a Draft or a failed Release can be ended.");
    }

    let project = Project::find_or_fail(release.project_id).await?;
    let (worktree, branch) = worktree_of(&project, &release);
    git::remove_worktree(&project.path, &worktree, &branch).await;

    update!(Effort::query().filter(Effort::release_id.eq(release.id)) { release_id: None::<i64> }).await?;
    update!(release {
        state: state::ENDED,
        error: None::<String>
    })
    .await?;

    announce(&release).await
}

fn refuse_while_busy(release: &Release) -> laravel::Result<()> {
    if release.busy.is_some() {
        laravel::abort!(409, "Loom is still busy with this Release.");
    }

    Ok(())
}

pub async fn efforts_of(release_id: i64) -> laravel::Result<Vec<Effort>> {
    Effort::query()
        .filter(Effort::release_id.eq(release_id))
        .order_by(Effort::id.asc())
        .get()
        .await
}

/// Moves the Release on in the background, recording a failure on it rather than losing it.
async fn publish(release_id: i64, from: &'static str) -> laravel::Result<()> {
    update!(Release::query().filter(Release::id.eq(release_id)) {
        state: from,
        busy: "Starting",
        error: None::<String>,
    })
    .await?;
    announce(&Release::find_or_fail(release_id).await?).await?;

    laravel::task::background(async move {
        let outcome = run(release_id, from).await;

        if let Err(error) = &outcome {
            update!(Release::query().filter(Release::id.eq(release_id)) {
                state: state::FAILED,
                busy: None::<String>,
                error: error.to_string(),
            })
            .await?;
            announce(&Release::find_or_fail(release_id).await?).await?;
        }

        outcome
    })
}

async fn run(release_id: i64, from: &str) -> laravel::Result<()> {
    let release = Release::find_or_fail(release_id).await?;
    let project = Project::find_or_fail(release.project_id).await?;
    let config = project_config::load(&project).await;
    let Some(versioning) = config.versioning.clone() else {
        return Err(laravel::Error::msg("the Project no longer versions its Releases"));
    };
    let (worktree, branch) = worktree_of(&project, &release);
    let identity = Identity::of_user(release.user_id).await?;
    let env = vec![
        ("LOOM_VERSION", release.version.clone()),
        ("LOOM_BUMP", release.bump.clone()),
    ];

    git::remove_worktree(&project.path, &worktree, &branch).await;

    if from == state::GATING {
        doing(release_id, "Making the version commit").await?;
        let _ = git::fetch(&identity, &project.path, &["fetch", "--quiet", "--tags", "origin"]).await;
        let base = git::base_ref(&project.path, &config.base_branch).await;
        git::add_worktree(&project.path, &worktree, &branch, &base).await?;
        version_commit(&release, &versioning, &worktree).await?;

        doing(release_id, "Running the Gates").await?;
        let declared: Vec<_> = config
            .gates_for("release")
            .into_iter()
            .chain(config.gates_for("merge"))
            .collect();
        let runs = gates::run(
            gates::Checked::Release(release_id),
            "release",
            &worktree,
            &declared,
            &env,
        )
        .await?;

        if !gates::all_passed(&runs, &declared) {
            git::remove_worktree(&project.path, &worktree, &branch).await;

            return Err(laravel::Error::msg(gates::failure_report(&runs)));
        }

        update!(Release::query().filter(Release::id.eq(release_id)) { state: state::PUBLISHING }).await?;
        doing(release_id, "Pushing the version commit").await?;
        push(&identity, &worktree, &format!("HEAD:refs/heads/{}", config.base_branch)).await?;

        if versioning.release_branch != config.base_branch {
            push(
                &identity,
                &worktree,
                &format!("HEAD:refs/heads/{}", versioning.release_branch),
            )
            .await?;
        }

        if let Some(tag) = &release.tag {
            doing(release_id, "Tagging").await?;
            git::output_as(
                &git::Author::of_user(release.user_id).await?,
                &worktree,
                &["tag", "--force", "--annotate", tag, "--message", tag],
            )
            .await?;
            push(&identity, &worktree, &format!("refs/tags/{tag}")).await?;
        }

        update!(Release::query().filter(Release::id.eq(release_id)) { tagged: true }).await?;
    } else {
        let at = release
            .tag
            .clone()
            .unwrap_or_else(|| format!("origin/{}", versioning.release_branch));
        let _ = git::fetch(&identity, &project.path, &["fetch", "--quiet", "--tags", "origin"]).await;
        git::output(&project.path, &["worktree", "add", "--detach", &worktree, &at]).await?;
    }

    let mut artifact_env = env.clone();
    artifact_env.push(("LOOM_RELEASE_NOTES", release.notes.clone()));
    let built = build_artifacts(
        release_id,
        &config.artifacts,
        &worktree,
        &release.version,
        &artifact_env,
    )
    .await?;

    let url = match (&release.tag, &config.github_url) {
        (Some(tag), Some(_)) => {
            doing(release_id, "Publishing on GitHub").await?;
            Some(github::publish_release(&worktree, &identity, tag, &release.notes, &built).await?)
        }
        _ => None,
    };

    git::remove_worktree(&project.path, &worktree, &branch).await;
    let _ = git::fetch(
        &identity,
        &project.path,
        &["fetch", "--quiet", "--prune", "--tags", "origin"],
    )
    .await;
    // Also on a retry: the run that pushed the version commit stopped before it got this far.
    checkout::fast_forward_after(
        gates::Checked::Release(release_id),
        &project,
        &identity,
        &config.base_branch,
    )
    .await?;

    update!(Release::query().filter(Release::id.eq(release_id)) {
        state: state::PUBLISHED,
        busy: None::<String>,
        url: url,
        published_at: laravel::now(),
    })
    .await?;
    announce(&Release::find_or_fail(release_id).await?).await
}

/// Pushes `refspec` to `origin` as the User who cut the Release.
async fn push(identity: &Identity, worktree: &str, refspec: &str) -> laravel::Result<()> {
    git::publish(identity, worktree, &["push", "origin", refspec])
        .await?
        .ensure_successful()?;

    Ok(())
}

/// Writes the Version into the Project's version files and the Release notes into its changelog,
/// and commits them. A Release whose files already say its Version needs no commit.
async fn version_commit(release: &Release, versioning: &Versioning, worktree: &str) -> laravel::Result<()> {
    for file in &versioning.files {
        let path = Path::new(worktree).join(&file.path);
        let text = tokio::fs::read_to_string(&path)
            .await
            .map_err(|error| laravel::Error::msg(format!("`{}`: {error}", file.path)))?;
        let written = versioning::write(&file.kind, &text, &release.version)
            .map_err(|error| laravel::Error::msg(format!("`{}`: {error}", file.path)))?;
        tokio::fs::write(&path, written).await?;

        if file.kind == FileKind::Cargo
            && let Some(name) = versioning::cargo_package_name(&text)
            && let Some(lock) = cargo_lock_of(&path, Path::new(worktree))
            && let Ok(locked) = tokio::fs::read_to_string(&lock).await
        {
            tokio::fs::write(&lock, versioning::write_cargo_lock(&locked, &name, &release.version)).await?;
        }
    }

    if let Some(changelog) = &versioning.changelog {
        let path = Path::new(worktree).join(changelog);
        let current = tokio::fs::read_to_string(&path).await.unwrap_or_default();
        let heading = release.tag.clone().unwrap_or_else(|| release.version.clone());
        let today = laravel::now().format("%Y-%m-%d").to_string();

        // A retry after the version commit was pushed finds the entry already there.
        if !current.contains(&format!("## {heading} (")) {
            tokio::fs::write(
                &path,
                with_entry(&current, &format!("## {heading} ({today})"), &release.notes),
            )
            .await?;
        }
    }

    if git::uncommitted(worktree).await?.is_empty() {
        return Ok(());
    }

    git::output(worktree, &["add", "-A"]).await?;
    git::output_as(
        &git::Author::of_user(release.user_id).await?,
        worktree,
        &[
            "commit",
            "--quiet",
            "--message",
            &format!("chore: release {}", release.version),
        ],
    )
    .await?;

    Ok(())
}

/// The changelog with a new entry on top, under its title if it has one.
fn with_entry(changelog: &str, heading: &str, notes: &str) -> String {
    let entry = format!("{heading}\n\n{}\n", notes.trim());

    if changelog.trim().is_empty() {
        return format!("# Changelog\n\n{entry}");
    }

    match changelog.strip_prefix("# ").and_then(|rest| rest.split_once('\n')) {
        Some((title, rest)) => format!("# {title}\n\n{entry}\n{}", rest.trim_start()),
        None => format!("{entry}\n{changelog}"),
    }
}

/// The `Cargo.lock` a manifest's package is locked in: its own, or its workspace's further up.
fn cargo_lock_of(manifest: &Path, root: &Path) -> Option<PathBuf> {
    manifest
        .ancestors()
        .skip(1)
        .take_while(|folder| folder.starts_with(root))
        .map(|folder| folder.join("Cargo.lock"))
        .find(|lock| lock.is_file())
}

/// Builds each Artifact in the Worktree and returns the files to attach.
async fn build_artifacts(
    release_id: i64,
    artifacts: &[Artifact],
    worktree: &str,
    version: &str,
    env: &[(&str, String)],
) -> laravel::Result<Vec<String>> {
    let mut built = Vec::new();

    for artifact in artifacts {
        doing(release_id, "Building the Artifacts").await?;

        let mut process = Process::shell(artifact.run.clone())
            .path(worktree)
            .timeout(timeout_seconds(&artifact.timeout).unwrap_or(1800).seconds());

        for (name, value) in env {
            process = process.env(*name, value.clone());
        }

        let result = process.run().await?;

        if result.failed() {
            return Err(laravel::Error::msg(format!(
                "The Artifact `{}` didn't build:\n\n{}{}",
                artifact.name,
                result.output(),
                result.error_output()
            )));
        }

        for pattern in &artifact.files {
            let pattern = pattern.replace("{version}", version);
            let found = matching_files(Path::new(worktree), &pattern);

            if found.is_empty() {
                return Err(laravel::Error::msg(format!(
                    "The Artifact `{}` built no file matching `{pattern}`.",
                    artifact.name
                )));
            }

            built.extend(found.into_iter().map(|path| path.display().to_string()));
        }
    }

    Ok(built)
}

/// The files a pattern names, where `*` may stand for any part of the file's own name.
fn matching_files(root: &Path, pattern: &str) -> Vec<PathBuf> {
    let path = root.join(pattern);
    let (Some(folder), Some(name)) = (path.parent(), path.file_name().and_then(|name| name.to_str())) else {
        return Vec::new();
    };

    if !name.contains('*') {
        return if path.is_file() { vec![path] } else { Vec::new() };
    }

    let mut found: Vec<PathBuf> = std::fs::read_dir(folder)
        .into_iter()
        .flatten()
        .flatten()
        .map(|entry| entry.path())
        .filter(|candidate| {
            candidate.is_file()
                && candidate
                    .file_name()
                    .and_then(|candidate| candidate.to_str())
                    .is_some_and(|candidate| wildcard(name, candidate))
        })
        .collect();
    found.sort();

    found
}

fn wildcard(pattern: &str, name: &str) -> bool {
    let mut parts = pattern.split('*');
    let first = parts.next().unwrap_or_default();
    let Some(mut rest) = name.strip_prefix(first) else {
        return false;
    };
    let parts: Vec<&str> = parts.collect();

    for (index, part) in parts.iter().enumerate() {
        if index == parts.len() - 1 {
            return rest.ends_with(part);
        }

        match rest.find(part) {
            Some(at) => rest = &rest[at + part.len()..],
            None => return false,
        }
    }

    rest.is_empty()
}

/// The Release notes Loom drafts from the Efforts, grouped by how far each moves the Version. An
/// Effort without a Spec is told by its summary.
fn notes(efforts: &[Effort]) -> String {
    let groups = [
        (Bump::Major, "Breaking changes"),
        (Bump::Minor, "Features"),
        (Bump::Patch, "Fixes"),
        (Bump::None, "Other"),
    ];
    let mut notes = Vec::new();

    for (bump, heading) in groups {
        let lines: Vec<String> = efforts
            .iter()
            .filter(|effort| effective_bump(effort) == bump)
            .map(|effort| {
                let title = effort.release_note();

                match (effort.pr_number, &effort.pr_url) {
                    (Some(number), Some(url)) => format!("- {title} ([#{number}]({url}))"),
                    _ => format!("- {title}"),
                }
            })
            .collect();

        if !lines.is_empty() {
            notes.push(format!("### {heading}\n\n{}", lines.join("\n")));
        }
    }

    notes.join("\n\n")
}

fn worktree_of(project: &Project, release: &Release) -> (String, String) {
    let slug = format!("release-{}", release.version);
    let worktree = Path::new(&project.path)
        .join(".loom")
        .join("worktrees")
        .join(&slug)
        .display()
        .to_string();

    (worktree, format!("loom/{slug}"))
}

async fn doing(release_id: i64, label: &str) -> laravel::Result<()> {
    update!(Release::query().filter(Release::id.eq(release_id)) { busy: label }).await?;
    announce(&Release::find_or_fail(release_id).await?).await
}

async fn announce(release: &Release) -> laravel::Result<()> {
    let hub = laravel::resolve::<SessionHub>().await?;
    hub.changed("releases", release.id, None);
    hub.changed("projects", release.project_id, None);

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_changelog_gets_the_new_entry_under_its_title() {
        assert_eq!(
            with_entry("# Changelog\n\n## v0.1.0\n\nOld.\n", "## v0.2.0", "New."),
            "# Changelog\n\n## v0.2.0\n\nNew.\n\n## v0.1.0\n\nOld.\n"
        );
        assert_eq!(
            with_entry("", "## v0.1.0", "First."),
            "# Changelog\n\n## v0.1.0\n\nFirst.\n"
        );
    }

    #[test]
    fn a_star_stands_for_any_part_of_a_file_name() {
        assert!(wildcard("loom-*.zip", "loom-0.2.0-windows.zip"));
        assert!(wildcard("*.exe", "loom.exe"));
        assert!(!wildcard("*.exe", "loom.exe.sig"));
        assert!(!wildcard("loom-*.zip", "other-0.2.0.zip"));
    }
}
