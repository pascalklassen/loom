//! Reads what one Claude Code process says and turns it into the Session's Transcript and state.

use std::sync::Arc;

use laravel::model::{create, update};
use serde_json::{Value, json};
use tokio::sync::mpsc::UnboundedReceiver;

use super::{ClaudeInfo, CommandOption, ModelOption, SessionHub};
use crate::claude::protocol::{self, ASK_USER_QUESTION};
use crate::claude::{Block, Claude, Incoming, Output, Role};
use crate::models::session::state;
use crate::models::waiting_point::{kind, status};
use crate::models::{Session, WaitingPoint};

pub const INITIALIZE: &str = "loom-initialize";

/// A tool result can be a whole file; the Transcript keeps enough of it to read.
const RESULT_LIMIT: usize = 30_000;

pub async fn run(session_id: i64, claude: Arc<Claude>, mut output: UnboundedReceiver<Output>) {
    let hub = match laravel::resolve::<SessionHub>().await {
        Ok(hub) => hub,
        Err(error) => return laravel::report(error),
    };

    while let Some(output) = output.recv().await {
        let handled = match output {
            Output::Message(message) => handle(&hub, session_id, &claude, &message).await,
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

async fn handle(hub: &SessionHub, session_id: i64, claude: &Claude, message: &Value) -> laravel::Result<()> {
    match protocol::parse(message) {
        Incoming::Init { .. } => {
            update!(Session::query().filter(Session::id.eq(session_id)) { claude_started: true }).await?;
        }
        Incoming::Blocks {
            role,
            parent_tool_use_id,
            blocks,
            replay,
        } => {
            for block in blocks {
                record(hub, session_id, role, parent_tool_use_id.as_deref(), block, replay).await?;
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
            hub.remember(claude_info(&response));
        }
        Incoming::ModeChanged { permission_mode } => {
            update!(Session::query().filter(Session::id.eq(session_id)) { permission_mode: permission_mode }).await?;
            hub.publish_state(session_id).await?;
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

            // A request the turn was waiting on can't outlive the turn.
            for waiting_point in hub.pending_waiting_points(session_id).await? {
                if waiting_point.request_id.is_some() {
                    hub.resolve(waiting_point, "cancelled", None).await?;
                }
            }

            let session = Session::find_or_fail(session_id).await?;

            if session.state != state::ENDED {
                hub.set_state(session_id, state::IDLE).await?;
                hub.settle(session_id).await?;
            }

            crate::factory::turn_ended(&session).await?;
        }
        Incoming::Response { .. } | Incoming::Other => {}
    }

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
            },
        ) => {
            if content.len() > RESULT_LIMIT {
                content.truncate(content.floor_char_boundary(RESULT_LIMIT));
                content.push_str("\n… (cut short by Loom)");
            }

            hub.append(
                session_id,
                "tool_result",
                json!({
                    "tool_use_id": tool_use_id,
                    "content": content,
                    "is_error": is_error,
                    "parent_tool_use_id": parent,
                }),
            )
            .await?;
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
    hub.forget_process(session_id, claude);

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
                    Some(ModelOption {
                        value: model["value"].as_str()?.to_owned(),
                        label: model["displayName"].as_str()?.to_owned(),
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

/// Starts Claude Code only to learn its version, models and Skills, then lets it go.
pub async fn probe() {
    let Ok(hub) = laravel::resolve::<SessionHub>().await else {
        return;
    };

    let asked = async {
        let launch = super::probe_launch().await.ok()?;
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
        Some(info) => hub.remember(info),
        None => hub.probe_failed(),
    }
}
