//! What a Project declares about itself in its `.loom` folder.

use std::collections::HashMap;
use std::path::Path;

use serde::{Deserialize, Serialize};

use super::git;

#[derive(Debug, Clone, Serialize)]
pub struct ProjectConfig {
    /// Whether the Project has a `.loom` folder at all.
    pub present: bool,
    /// What is wrong with the folder's files, if anything. The rest then holds the defaults.
    pub error: Option<String>,
    pub base_branch: String,
    pub parallel_tickets: i64,
    pub merge_method: String,
    #[serde(skip)]
    stages: HashMap<String, StageFile>,
    pub gates: Vec<Gate>,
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
    #[serde(default)]
    stages: HashMap<String, StageFile>,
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

const STAGES: [(&str, &str, &str); 7] = [
    ("grill", "loom:grill-with-docs", "default"),
    ("spec", "loom:to-spec", "default"),
    ("tickets", "loom:to-tickets", "default"),
    ("implement", "loom:implement", "auto"),
    ("review", "loom:code-review", "default"),
    ("fix", "loom:implement", "auto"),
    ("pr", "loom:pr", "default"),
];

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

    pub fn gates_for(&self, when: &str) -> Vec<Gate> {
        self.gates.iter().filter(|gate| gate.when == when).cloned().collect()
    }
}

/// Reads the Project's `.loom` folder from its main checkout, so an Effort can't loosen the Gates
/// it has to pass. A Project without the folder, or with a broken one, gets the defaults.
pub async fn load(project_path: &str) -> ProjectConfig {
    let folder = Path::new(project_path).join(".loom");
    let default_branch = git::default_branch(project_path).await;

    let defaults = |present: bool, error: Option<String>| ProjectConfig {
        present,
        error,
        base_branch: default_branch.clone(),
        parallel_tickets: 3,
        merge_method: "merge".to_owned(),
        stages: HashMap::new(),
        gates: Vec::new(),
    };

    if !folder.is_dir() {
        return defaults(false, None);
    }

    match read(&folder).await {
        Ok((file, gates)) => {
            let mut config = defaults(true, None);

            config.base_branch = file.base_branch.unwrap_or(config.base_branch);
            config.parallel_tickets = file.parallel_tickets.unwrap_or(3).clamp(1, 12);
            config.merge_method = file.merge_method.unwrap_or(config.merge_method);
            config.stages = file.stages;
            config.gates = gates;

            config
        }
        Err(error) => defaults(true, Some(error)),
    }
}

async fn read(folder: &Path) -> Result<(ConfigFile, Vec<Gate>), String> {
    let config_path = folder.join("config.yaml");

    let file = match tokio::fs::read_to_string(&config_path).await {
        Ok(text) => parse_config(&text).map_err(|error| format!(".loom/config.yaml: {error}"))?,
        Err(_) => ConfigFile::default(),
    };

    let mut gates = Vec::new();

    if let Ok(mut entries) = tokio::fs::read_dir(folder.join("gates")).await {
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
                .unwrap_or("gate")
                .to_owned();
            let shown = format!(
                ".loom/gates/{}",
                path.file_name().and_then(|name| name.to_str()).unwrap_or_default()
            );
            let text = tokio::fs::read_to_string(&path)
                .await
                .map_err(|error| format!("{shown}: {error}"))?;

            gates.push(parse_gate(&stem, &text).map_err(|error| format!("{shown}: {error}"))?);
        }
    }

    gates.sort_by(|left, right| left.name.cmp(&right.name));

    Ok((file, gates))
}

fn parse_config(text: &str) -> Result<ConfigFile, String> {
    if text.trim().is_empty() {
        return Ok(ConfigFile::default());
    }

    let file: ConfigFile = serde_saphyr::from_str(text).map_err(|error| error.to_string())?;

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

    Ok(file)
}

fn parse_gate(file_stem: &str, text: &str) -> Result<Gate, String> {
    let file: GateFile = serde_saphyr::from_str(text).map_err(|error| error.to_string())?;
    let kind = file.kind.unwrap_or_else(|| "command".to_owned());

    if kind != "command" {
        return Err(format!(
            "kind is `{kind}`, but the only kind of Gate Loom can run yet is command"
        ));
    }

    if file.when != "ticket" && file.when != "merge" {
        return Err(format!("when is `{}`, but must be ticket or merge", file.when));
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

        assert!(error.contains("must be ticket or merge"), "{error}");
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
}
