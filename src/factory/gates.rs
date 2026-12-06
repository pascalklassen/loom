//! Runs a Project's Gates. A Gate is run by Loom, never by Claude Code, so a pass is a fact.

use std::collections::HashSet;

use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::process::{Process, ProcessTimedOut};

use super::git;
use super::project_config::{Gate, timeout_seconds};
use crate::models::gate_run::status;
use crate::models::{Effort, GateRun, Map, Release, Triage};
use crate::sessions::SessionHub;

/// Gates run without a terminal, so tools print no colour unless told to. A Gate that wants plain
/// output unsets these in its own command.
const FORCED_COLOUR: [(&str, &str); 3] = [
    ("FORCE_COLOR", "1"),
    ("CLICOLOR_FORCE", "1"),
    ("CARGO_TERM_COLOR", "always"),
];

/// The end of a Gate's output is where the failure is, so that is what Loom keeps.
const OUTPUT_LIMIT: usize = 60_000;

/// What a run of Gates checks: an Effort's change, one Ticket of it, a Release, or a Map's or a
/// Triage's documents on their way to the Base branch.
#[derive(Debug, Clone, Copy)]
pub enum Checked {
    Effort { effort_id: i64, ticket_id: Option<i64> },
    Release(i64),
    Map(i64),
    Triage(i64),
}

impl Checked {
    /// Tells the pages that what this names changed.
    pub async fn announce(self, hub: &SessionHub) -> laravel::Result<()> {
        match self {
            Self::Effort { effort_id, .. } => {
                hub.changed("efforts", effort_id, Effort::find_or_fail(effort_id).await?.user_id);
            }
            Self::Release(release_id) => hub.changed("releases", release_id, None),
            Self::Map(map_id) => hub.changed("maps", map_id, Map::find_or_fail(map_id).await?.user_id),
            Self::Triage(triage_id) => {
                hub.changed("triages", triage_id, Triage::find_or_fail(triage_id).await?.user_id);
            }
        }

        Ok(())
    }

    /// Keeps why the checkout's Base branch couldn't be Fast-forwarded after this landed, or
    /// forgets it once it could.
    pub async fn record_fast_forward(self, failed: Option<String>) -> laravel::Result<()> {
        match self {
            Self::Effort { effort_id, .. } => {
                update!(Effort::query().filter(Effort::id.eq(effort_id)) { fast_forward_failed: failed }).await?;
            }
            Self::Release(release_id) => {
                update!(Release::query().filter(Release::id.eq(release_id)) { fast_forward_failed: failed }).await?;
            }
            Self::Map(map_id) => {
                update!(Map::query().filter(Map::id.eq(map_id)) { fast_forward_failed: failed }).await?;
            }
            Self::Triage(triage_id) => {
                update!(Triage::query().filter(Triage::id.eq(triage_id)) { fast_forward_failed: failed }).await?;
            }
        }

        Ok(())
    }

    /// The most recent run of each of the trigger's Gates on what this names.
    pub async fn latest_runs(self, trigger: &str) -> laravel::Result<Vec<GateRun>> {
        let whose = match self {
            Self::Effort { effort_id, .. } => GateRun::effort_id.eq(effort_id),
            Self::Release(release_id) => GateRun::release_id.eq(release_id),
            Self::Map(map_id) => GateRun::map_id.eq(map_id),
            Self::Triage(triage_id) => GateRun::triage_id.eq(triage_id),
        };
        let runs = GateRun::query()
            .filter(whose & GateRun::trigger.eq(trigger))
            .order_by(GateRun::id.desc())
            .get()
            .await?;
        let mut seen = HashSet::new();

        Ok(runs.into_iter().filter(|run| seen.insert(run.name.clone())).collect())
    }
}

/// Runs the Gates in `cwd`, in order, stopping at the first that doesn't pass. Each Gate's command
/// sees `env` (the Bump and Version it checks) and colour forced on, beside Loom's own environment.
/// Returns the runs.
pub async fn run(
    checked: Checked,
    trigger: &str,
    cwd: &str,
    gates: &[Gate],
    env: &[(&str, String)],
) -> laravel::Result<Vec<GateRun>> {
    let hub = laravel::resolve::<SessionHub>().await?;
    let head_sha = git::head(cwd).await.ok();
    let mut runs = Vec::new();

    let (effort_id, ticket_id, release_id, map_id, triage_id) = match checked {
        Checked::Effort { effort_id, ticket_id } => (Some(effort_id), ticket_id, None, None, None),
        Checked::Release(release_id) => (None, None, Some(release_id), None, None),
        Checked::Map(map_id) => (None, None, None, Some(map_id), None),
        Checked::Triage(triage_id) => (None, None, None, None, Some(triage_id)),
    };

    for gate in gates {
        let mut run = create!(GateRun {
            effort_id,
            ticket_id,
            release_id,
            map_id,
            triage_id,
            trigger,
            name: &gate.name,
            command: &gate.run,
            status: status::RUNNING,
            output: "",
            head_sha: head_sha.clone(),
        })
        .await?;
        checked.announce(&hub).await?;

        let seconds = timeout_seconds(&gate.timeout).unwrap_or(600);
        let mut process = Process::shell(gate.run.clone()).path(cwd);

        for (name, value) in FORCED_COLOUR {
            process = process.env(name, value);
        }

        if std::env::var_os("TERM").is_none() {
            process = process.env("TERM", "xterm-256color");
        }

        for (name, value) in env {
            process = process.env(*name, value.clone());
        }

        let finished = process.timeout(seconds.seconds()).run().await;

        let (outcome, exit_code, output) = match finished {
            Ok(result) => {
                let output = format!("{}{}", result.output(), result.error_output());
                let outcome = if result.successful() {
                    status::PASSED
                } else {
                    status::FAILED
                };

                (outcome, result.exit_code().map(i64::from), output)
            }
            Err(error) => match error.downcast_ref::<ProcessTimedOut>() {
                Some(timed_out) => {
                    let result = timed_out.result();
                    let output = format!(
                        "{}{}\nTimed out after {}.",
                        result.output(),
                        result.error_output(),
                        gate.timeout
                    );

                    (status::ERRORED, None, output)
                }
                None => (status::ERRORED, None, format!("Loom couldn't run this Gate: {error}")),
            },
        };

        update!(run {
            status: outcome,
            exit_code: exit_code,
            output: tail(&output),
            finished_at: laravel::now()
        })
        .await?;
        checked.announce(&hub).await?;

        let passed = run.status == status::PASSED;
        runs.push(run);

        if !passed {
            break;
        }
    }

    Ok(runs)
}

pub fn all_passed(runs: &[GateRun], gates: &[Gate]) -> bool {
    runs.len() == gates.len() && runs.iter().all(|run| run.status == status::PASSED)
}

/// What an agent is told about the Gate that stopped its work.
pub fn failure_report(runs: &[GateRun]) -> String {
    match runs.iter().find(|run| run.status != status::PASSED) {
        Some(run) => format!(
            "The Gate `{}` did not pass.\n\nCommand: `{}`\nExit code: {}\n\nOutput (the end of it):\n\n```\n{}\n```",
            run.name,
            run.command,
            run.exit_code.map_or_else(|| "none".to_owned(), |code| code.to_string()),
            without_colour(&run.output).trim()
        ),
        None => String::new(),
    }
}

/// Gate output keeps its colour for the user; an agent reads it as clean text.
fn without_colour(output: &str) -> String {
    let mut plain = String::with_capacity(output.len());
    let mut chars = output.chars().peekable();

    while let Some(c) = chars.next() {
        if c != '\u{1b}' {
            plain.push(c);
            continue;
        }

        match chars.next() {
            // CSI: parameters, then one final byte from `@` to `~`.
            Some('[') => {
                for c in chars.by_ref() {
                    if ('@'..='~').contains(&c) {
                        break;
                    }
                }
            }
            // OSC (hyperlinks, titles): ends at BEL or ESC `\`.
            Some(']') => {
                while let Some(c) = chars.next() {
                    if c == '\u{7}' || (c == '\u{1b}' && chars.next_if_eq(&'\\').is_some()) {
                        break;
                    }
                }
            }
            // Character set choice, as `tput sgr0` prints: one more character.
            Some('(' | ')') => {
                chars.next();
            }
            _ => {}
        }
    }

    plain
}

fn tail(output: &str) -> String {
    if output.len() <= OUTPUT_LIMIT {
        return output.to_owned();
    }

    let start = output.ceil_char_boundary(output.len() - OUTPUT_LIMIT);

    format!("… (the start was cut by Loom)\n{}", &output[start..])
}
