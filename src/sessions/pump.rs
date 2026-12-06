//! Reads what one Claude Code process says and turns it into the Session's Transcript and state.

use std::sync::Arc;

use laravel::model::{create, update};
use serde_json::{Value, json};
use tokio::sync::mpsc::UnboundedReceiver;

use super::{ClaudeInfo, CommandOption, Logins, ModelOption, SessionHub};
use crate::claude::protocol::{self, ASK_USER_QUESTION};
use crate::claude::{Block, Claude, Incoming, Output, Role};
use crate::models::session::state;
use crate::models::waiting_point::{kind, status};
use crate::models::{Profile, Session, UsageSample, WaitingPoint};

pub const INITIALIZE: &str = "loom-initialize";
const USAGE: &str = "loom-usage";

/// A tool result can be a whole file; the Transcript keeps enough of it to read.
const RESULT_LIMIT: usize = 30_000;

/// A patch longer than this, in lines, would slow the Transcript down more than it helps to read.
const PATCH_LINE_LIMIT: usize = 5_000;

pub async fn run(session_id: i64, claude: Arc<Claude>, mut output: UnboundedReceiver<Output>) {
    let hub = match laravel::resolve::<SessionHub>().await {
        Ok(hub) => hub,
        Err(error) => return laravel::report(error),
    };

    let logins = match laravel::resolve::<Logins>().await {
        Ok(logins) => logins,
        Err(error) => return laravel::report(error),
    };
    let mut turn = Turn::default();

    while let Some(output) = output.recv().await {
        let handled = match output {
            Output::Message(message) => handle(&hub, &logins, &mut turn, session_id, &claude, &message).await,
            Output::Exited { code, stderr } => {
                let exited = exited(&hub, session_id, &claude, code, &stderr).await;

                if let Err(error) = exited {
                    laravel::report(error);
                }

                return;
            }
        };

        if let Err(error) = handled {
            laravel::report(error);
        }
    }
}

/// What Loom remembers of the turn under way, between the lines Claude Code writes.
#[derive(Default)]
struct Turn {
    /// Anthropic refused the Profile's login, so the turn did nothing.
    refused: bool,
}

async fn handle(
    hub: &SessionHub,
    logins: &Logins,
    turn: &mut Turn,
    session_id: i64,
    claude: &Claude,
    message: &Value,
) -> laravel::Result<()> {
    match protocol::parse(message) {
        Incoming::Init { .. } => {
            update!(Session::query().filter(Session::id.eq(session_id)) { claude_started: true }).await?;
        }
        Incoming::Blocks {
            role,
            parent_tool_use_id,
            blocks,
            replay,
            error,
        } => {
            for block in blocks {
                record(hub, session_id, role, parent_tool_use_id.as_deref(), block, replay).await?;
            }

            if !replay && error.as_deref() == Some(protocol::AUTHENTICATION_FAILED) {
                turn.refused = true;
                refused(hub, logins, session_id).await?;
            }
        }
        Incoming::TextDelta { text } => hub.publish_passing(session_id, "delta", json!({ "text": text })),
        Incoming::PermissionRequest {
            request_id,
            tool_name,
            tool_use_id,
            input,
            description,
            suggestions,
        } => {
            // Loom's own tools are how an agent hands work over, so they never wait for the user.
            if tool_name.starts_with("mcp__loom__") {
                claude.send(&protocol::allow(&request_id, &input, &[]));

                return Ok(());
            }

            let kind = if tool_name == ASK_USER_QUESTION {
                kind::QUESTION
            } else {
                kind::PERMISSION
            };
            let payload = json!({
                "tool_name": tool_name,
                "tool_use_id": tool_use_id,
                "input": input,
                "description": description,
                "suggestions": suggestions,
            });

            let waiting_point = create!(WaitingPoint {
                session_id,
                request_id: request_id,
                kind,
                status: status::PENDING,
                payload: (payload),
            })
            .await?;

            hub.append(session_id, "waiting_point", shown(&waiting_point)).await?;
            hub.set_state(session_id, state::NEEDS_YOU).await?;
        }
        Incoming::RequestCancelled { request_id } => {
            let withdrawn = WaitingPoint::query()
                .filter(
                    WaitingPoint::session_id.eq(session_id)
                        & WaitingPoint::request_id.eq(request_id)
                        & WaitingPoint::status.eq(status::PENDING),
                )
                .get()
                .await?;

            for waiting_point in withdrawn {
                hub.resolve(waiting_point, "cancelled", None).await?;
            }

            hub.settle(session_id).await?;
        }
        Incoming::Response {
            request_id,
            success: true,
            response,
        } if request_id == INITIALIZE => {
            let session = Session::find_or_fail(session_id).await?;
            hub.remember(session.profile_id, Some(session.user_id), claude_info(&response));
        }
        Incoming::ModeChanged { permission_mode } => {
            update!(Session::query().filter(Session::id.eq(session_id)) { permission_mode: permission_mode }).await?;
            hub.publish_state(session_id).await?;
        }
        Incoming::Usage { windows, on_credits } => {
            let session = Session::find_or_fail(session_id).await?;

            if hub.record_usage(session.profile_id, Some(session.user_id), windows, Some(on_credits)) {
                hub.notice(
                    session_id,
                    "The Usage limit is reached, so this Session now runs on Usage credits.",
                    "warning",
                )
                .await?;
            }
        }
        Incoming::Retrying { attempt, error } => {
            let text = format!("Claude Code is retrying after an API error ({error}, attempt {attempt}).");
            hub.notice(session_id, &text, "warning").await?;
        }
        Incoming::Result {
            is_error,
            subtype,
            errors,
            duration_ms,
            cost_usd,
        } => {
            hub.append(
                session_id,
                "result",
                json!({
                    "is_error": is_error,
                    "subtype": subtype,
                    "errors": errors,
                    "duration_ms": duration_ms,
                    "cost_usd": cost_usd,
                }),
            )
            .await?;

            let profile_id = Session::find_or_fail(session_id).await?.profile_id;

            if let Some(sample) = cost_usd.and_then(|total| hub.spend(session_id, profile_id, total)) {
                create!(UsageSample {
                    profile_id: sample.profile_id,
                    window: sample.window,
                    percent: sample.percent,
                    cost_usd: sample.cost_usd,
                    created_at: laravel::now(),
                })
                .await?;
            }

            // A request the turn was waiting on can't outlive the turn.
            for waiting_point in hub.pending_waiting_points(session_id).await? {
                if waiting_point.request_id.is_some() {
                    hub.resolve(waiting_point, "cancelled", None).await?;
                }
            }

            let session = Session::find_or_fail(session_id).await?;
            let limited = is_error.then(|| hub.usage_resets_at(session.profile_id)).flatten();
            let refused = std::mem::take(&mut turn.refused);

            if !is_error && logins.accepted(session.profile_id) {
                hub.changed("profiles", session.profile_id.unwrap_or(0), session.user_id);
            }

            if session.state != state::ENDED {
                match limited {
                    _ if refused => hub.set_state(session_id, state::INTERRUPTED).await?,
                    Some(resets_at) => {
                        let text = format!("Usage limit reached. It resets at {}.", local_time(resets_at));

                        hub.notice(session_id, &text, "warning").await?;
                        hub.set_state(session_id, state::INTERRUPTED).await?;
                    }
                    None => {
                        hub.set_state(session_id, state::IDLE).await?;
                        hub.settle(session_id).await?;
                    }
                }
            }

            crate::factory::turn_ended(&session).await?;
        }
        Incoming::Response { .. } | Incoming::Other => {}
    }

    Ok(())
}

/// The turn can't go on until the user logs in again, so Loom says so and marks the Profile.
async fn refused(hub: &SessionHub, logins: &Logins, session_id: i64) -> laravel::Result<()> {
    let session = Session::find_or_fail(session_id).await?;
    let profile = match session.profile_id {
        Some(profile_id) => Profile::find(profile_id).await?,
        None => None,
    };

    logins.refused(session.profile_id);
    hub.changed("profiles", session.profile_id.unwrap_or(0), session.user_id);

    let text = match &profile {
        Some(profile) => format!(
            "Claude Code isn't logged in to {}. Log in, then send a message to carry on.",
            profile.name
        ),
        None => "Claude Code isn't logged in. Run `claude auth login` in a terminal, then send a message to carry on."
            .to_owned(),
    };

    hub.append(
        session_id,
        "notice",
        json!({ "text": text, "level": "error", "login": session.profile_id }),
    )
    .await?;

    Ok(())
}

async fn record(
    hub: &SessionHub,
    session_id: i64,
    role: Role,
    parent: Option<&str>,
    block: Block,
    replay: bool,
) -> laravel::Result<()> {
    match (role, block) {
        (Role::Assistant, Block::Text(text)) => {
            hub.append(
                session_id,
                "assistant_text",
                json!({ "text": text, "parent_tool_use_id": parent }),
            )
            .await?;
        }
        (Role::Assistant, Block::Thinking(text)) => {
            if !text.trim().is_empty() {
                hub.append(session_id, "thinking", json!({ "text": text })).await?;
            }
        }
        (_, Block::ToolUse { id, name, input }) => {
            hub.append(
                session_id,
                "tool_use",
                json!({ "id": id, "name": name, "input": input, "parent_tool_use_id": parent }),
            )
            .await?;
        }
        (
            _,
            Block::ToolResult {
                tool_use_id,
                mut content,
                is_error,
                edit,
            },
        ) => {
            if content.len() > RESULT_LIMIT {
                content.truncate(content.floor_char_boundary(RESULT_LIMIT));
                content.push_str("\n… (cut short by Loom)");
            }

            let mut data = json!({
                "tool_use_id": tool_use_id,
                "content": content,
                "is_error": is_error,
                "parent_tool_use_id": parent,
            });

            if let Some(edit) = &edit {
                let lines: usize = edit.hunks.iter().map(|hunk| hunk.lines.len()).sum();

                if lines > PATCH_LINE_LIMIT {
                    data["patch_too_large"] = json!(true);
                } else {
                    data["patch"] = json!({ "path": edit.path, "hunks": edit.hunks });
                }
            }

            hub.append(session_id, "tool_result", data).await?;

            if let Some(edit) = edit.filter(|_| !replay) {
                hub.record_edit(session_id, &edit).await?;
            }
        }
        // Loom records what the user sends itself; what Claude Code adds on its own is a marker
        // such as "[Request interrupted by user]".
        (Role::User, Block::Text(text)) => {
            if !replay && parent.is_none() && text.starts_with("[Request interrupted") {
                hub.notice(session_id, "Stopped.", "info").await?;
            }
        }
        (Role::User, Block::Thinking(_)) => {}
    }

    Ok(())
}

async fn exited(
    hub: &SessionHub,
    session_id: i64,
    claude: &Arc<Claude>,
    code: Option<i32>,
    stderr: &str,
) -> laravel::Result<()> {
    // A process Loom let go of may only be seen to exit once the next message has started the
    // Session's new one, so its exit says nothing about the turn now underway.
    if !hub.forget_process(session_id, claude) {
        return Ok(());
    }

    let session = Session::find_or_fail(session_id).await?;

    if session.state == state::WORKING || session.state == state::NEEDS_YOU {
        hub.cancel_waiting_points(session_id, false).await?;

        let reason = stderr.trim().lines().last().unwrap_or_default();
        let text = match (code, reason.is_empty()) {
            (Some(code), false) => format!("Claude Code stopped unexpectedly (exit code {code}): {reason}"),
            (Some(code), true) => format!("Claude Code stopped unexpectedly (exit code {code})."),
            (None, _) => "Claude Code stopped unexpectedly.".to_owned(),
        };

        hub.notice(session_id, &text, "error").await?;
        hub.set_state(session_id, state::INTERRUPTED).await?;
        crate::factory::turn_ended(&session).await?;
    }

    Ok(())
}

/// The part of a Waiting point a page needs to show it.
pub fn shown(waiting_point: &WaitingPoint) -> Value {
    let payload = &waiting_point.payload;

    match waiting_point.kind.as_str() {
        kind::PERMISSION => json!({
            "id": waiting_point.id,
            "kind": kind::PERMISSION,
            "tool_name": payload["tool_name"],
            "input": payload["input"],
            "description": payload["description"],
            "can_always_allow": payload["suggestions"].as_array().is_some_and(|suggestions| !suggestions.is_empty()),
        }),
        kind::QUESTION => json!({
            "id": waiting_point.id,
            "kind": kind::QUESTION,
            "questions": payload["input"]["questions"],
        }),
        kind::SCAN => json!({
            "id": waiting_point.id,
            "kind": kind::SCAN,
            "opportunities": payload["opportunities"],
            "top": payload["top"],
        }),
        _ => json!({
            "id": waiting_point.id,
            "kind": kind::ROUND,
            "questions": payload["questions"],
        }),
    }
}

fn claude_info(response: &Value) -> ClaudeInfo {
    let models = response["models"]
        .as_array()
        .map(|models| {
            models
                .iter()
                .filter_map(|model| {
                    let reasoning_levels = match model["supportsEffort"].as_bool() {
                        Some(true) => model["supportedEffortLevels"]
                            .as_array()
                            .map(|levels| {
                                levels
                                    .iter()
                                    .filter_map(|level| level.as_str().map(str::to_owned))
                                    .collect()
                            })
                            .unwrap_or_default(),
                        _ => Vec::new(),
                    };

                    Some(ModelOption {
                        value: model["value"].as_str()?.to_owned(),
                        label: model["displayName"].as_str()?.to_owned(),
                        reasoning_levels,
                        more: model["overflow"].as_bool().unwrap_or(false),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    let commands = response["commands"]
        .as_array()
        .map(|commands| {
            commands
                .iter()
                .filter_map(|command| {
                    Some(CommandOption {
                        name: command["name"].as_str()?.to_owned(),
                        description: command["description"].as_str().unwrap_or_default().to_owned(),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    ClaudeInfo {
        version: response["claude_code_version"].as_str().map(str::to_owned),
        models,
        commands,
    }
}

/// How the user reads a moment: the time of day on this computer, with the day when it isn't today.
fn local_time(at: laravel::time::Timestamp) -> String {
    let zone = laravel::time::tz::TimeZone::system();
    let at = at.to_zoned_datetime(zone.clone());

    if at.date() == laravel::now().with_time_zone(zone).date() {
        at.strftime("%H:%M").to_string()
    } else {
        at.strftime("%a %-d %b, %H:%M").to_string()
    }
}

/// Starts Claude Code under a Profile only to ask how much of its Usage limit is used, then lets
/// it go.
pub async fn ask_for_usage(profile_id: Option<i64>, config_dir: Option<std::path::PathBuf>) {
    let Ok(hub) = laravel::resolve::<SessionHub>().await else {
        return;
    };

    let asked = async {
        let launch = super::probe_launch(config_dir).await.ok()?;
        let (claude, mut output) = Claude::start(&launch).ok()?;

        claude.send(&protocol::initialize(INITIALIZE));
        claude.send(&protocol::get_usage(USAGE));

        let answer = tokio::time::timeout(std::time::Duration::from_secs(30), async {
            while let Some(Output::Message(message)) = output.recv().await {
                match protocol::parse(&message) {
                    Incoming::Response {
                        request_id,
                        success,
                        response,
                    } if request_id == USAGE => return success.then(|| protocol::usage_windows(&response)),
                    _ => {}
                }
            }

            None
        })
        .await;

        claude.kill();

        answer.ok().flatten()
    };

    if let Some(windows) = asked.await {
        hub.record_usage(profile_id, super::owner_of(profile_id).await, windows, None);
    }
}

/// Starts Claude Code under a Profile only to learn its version, models and Skills, then lets it
/// go.
pub async fn probe(profile_id: Option<i64>) {
    let Ok(hub) = laravel::resolve::<SessionHub>().await else {
        return;
    };

    let asked = async {
        let config_dir = match profile_id {
            Some(profile_id) => Some(Profile::find(profile_id).await.ok()??.config_dir.into()),
            None => None,
        };
        let launch = super::probe_launch(config_dir).await.ok()?;
        let (claude, mut output) = Claude::start(&launch).ok()?;

        claude.send(&protocol::initialize(INITIALIZE));

        let answer = tokio::time::timeout(std::time::Duration::from_secs(30), async {
            while let Some(Output::Message(message)) = output.recv().await {
                if let Incoming::Response {
                    request_id,
                    success: true,
                    response,
                } = protocol::parse(&message)
                    && request_id == INITIALIZE
                {
                    return Some(claude_info(&response));
                }
            }

            None
        })
        .await;

        claude.kill();

        answer.ok().flatten()
    };

    match asked.await {
        Some(info) => hub.remember(profile_id, super::owner_of(profile_id).await, info),
        None => hub.probe_failed(profile_id),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_model_carries_the_reasoning_levels_it_supports() {
        let info = claude_info(&json!({
            "claude_code_version": "2.1.335",
            "models": [
                { "value": "opus", "displayName": "Opus 5.5", "supportsEffort": true,
                  "supportedEffortLevels": ["low", "medium", "high", "xhigh", "max"] },
                { "value": "haiku-4-5", "displayName": "Haiku 4.5", "supportsThinkingOff": true, "overflow": true },
            ],
        }));

        let shown: Vec<(&str, Vec<&str>, bool)> = info
            .models
            .iter()
            .map(|model| {
                (
                    model.value.as_str(),
                    model.reasoning_levels.iter().map(String::as_str).collect(),
                    model.more,
                )
            })
            .collect();

        assert_eq!(
            shown,
            [
                ("opus", vec!["low", "medium", "high", "xhigh", "max"], false),
                ("haiku-4-5", vec![], true),
            ]
        );
    }
}
