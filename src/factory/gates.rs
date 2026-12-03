//! Runs a Project's Gates. A Gate is run by Loom, never by Claude Code, so a pass is a fact.

use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::process::{Process, ProcessTimedOut};

use super::git;
use super::project_config::{Gate, timeout_seconds};
use crate::models::GateRun;
use crate::models::gate_run::status;
use crate::sessions::SessionHub;

/// The end of a Gate's output is where the failure is, so that is what Loom keeps.
const OUTPUT_LIMIT: usize = 60_000;

/// Runs the Gates in `cwd`, in order, stopping at the first that doesn't pass. Returns the runs.
pub async fn run(
    effort_id: i64,
    ticket_id: Option<i64>,
    trigger: &str,
    cwd: &str,
    gates: &[Gate],
) -> laravel::Result<Vec<GateRun>> {
    let hub = laravel::resolve::<SessionHub>().await?;
    let head_sha = git::head(cwd).await.ok();
    let mut runs = Vec::new();

    for gate in gates {
        let mut run = create!(GateRun {
            effort_id,
            ticket_id,
            trigger,
            name: &gate.name,
            command: &gate.run,
            status: status::RUNNING,
            output: "",
            head_sha: head_sha.clone(),
        })
        .await?;
        hub.changed("efforts", effort_id);

        let seconds = timeout_seconds(&gate.timeout).unwrap_or(600);
        let finished = Process::shell(gate.run.clone())
            .path(cwd)
            .timeout(seconds.seconds())
            .run()
            .await;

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
        hub.changed("efforts", effort_id);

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
            run.output.trim()
        ),
        None => String::new(),
    }
}

fn tail(output: &str) -> String {
    if output.len() <= OUTPUT_LIMIT {
        return output.to_owned();
    }

    let start = output.ceil_char_boundary(output.len() - OUTPUT_LIMIT);

    format!("… (the start was cut by Loom)\n{}", &output[start..])
}
