use serde_json::{Value, json};

/// The name of the tool Claude Code asks its own questions with. It reaches Loom as a permission
/// request, and its answer goes back as the tool's updated input.
pub const ASK_USER_QUESTION: &str = "AskUserQuestion";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Role {
    Assistant,
    User,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Block {
    Text(String),
    Thinking(String),
    ToolUse {
        id: String,
        name: String,
        input: Value,
    },
    ToolResult {
        tool_use_id: String,
        content: String,
        is_error: bool,
    },
}

/// A line Claude Code wrote, reduced to what Loom acts on.
#[derive(Debug, Clone, PartialEq)]
pub enum Incoming {
    /// A turn is starting in this conversation.
    Init {
        model: Option<String>,
        permission_mode: Option<String>,
        version: Option<String>,
    },
    /// Finished content from Claude Code (`Assistant`) or sent back to it (`User`).
    Blocks {
        role: Role,
        parent_tool_use_id: Option<String>,
        blocks: Vec<Block>,
        replay: bool,
    },
    /// A piece of the text block being written now.
    TextDelta {
        text: String,
    },
    /// A turn ended.
    Result {
        is_error: bool,
        subtype: String,
        errors: Vec<String>,
        duration_ms: Option<i64>,
        cost_usd: Option<f64>,
    },
    /// Claude Code can't call a tool until the host answers.
    PermissionRequest {
        request_id: String,
        tool_name: String,
        tool_use_id: Option<String>,
        input: Value,
        description: Option<String>,
        suggestions: Vec<Value>,
    },
    /// Claude Code withdrew a request it had made.
    RequestCancelled {
        request_id: String,
    },
    /// The answer to a request Loom made.
    Response {
        request_id: String,
        success: bool,
        response: Value,
    },
    /// The permission mode changed, by Loom's request or Claude Code's own doing.
    ModeChanged {
        permission_mode: String,
    },
    /// Claude Code is retrying the API after an error such as a rate limit.
    Retrying {
        attempt: i64,
        error: String,
    },
    Other,
}

pub fn parse(message: &Value) -> Incoming {
    match message["type"].as_str().unwrap_or_default() {
        "system" => parse_system(message),
        "assistant" => parse_blocks(message, Role::Assistant),
        "user" => parse_blocks(message, Role::User),
        "stream_event" => parse_stream_event(message),
        "result" => Incoming::Result {
            is_error: message["is_error"].as_bool().unwrap_or(false),
            subtype: text(&message["subtype"]).unwrap_or_default(),
            errors: message["errors"]
                .as_array()
                .map(|errors| errors.iter().filter_map(text).collect())
                .unwrap_or_default(),
            duration_ms: message["duration_ms"].as_i64(),
            cost_usd: message["total_cost_usd"].as_f64(),
        },
        "control_request" => parse_control_request(message),
        "control_cancel_request" => match text(&message["request_id"]) {
            Some(request_id) => Incoming::RequestCancelled { request_id },
            None => Incoming::Other,
        },
        "control_response" => {
            let response = &message["response"];

            match text(&response["request_id"]) {
                Some(request_id) => Incoming::Response {
                    request_id,
                    success: response["subtype"] == "success",
                    response: response["response"].clone(),
                },
                None => Incoming::Other,
            }
        }
        _ => Incoming::Other,
    }
}

fn parse_system(message: &Value) -> Incoming {
    match message["subtype"].as_str().unwrap_or_default() {
        "init" => Incoming::Init {
            model: text(&message["model"]),
            permission_mode: text(&message["permissionMode"]),
            version: text(&message["claude_code_version"]),
        },
        "status" => match text(&message["permissionMode"]) {
            Some(permission_mode) => Incoming::ModeChanged { permission_mode },
            None => Incoming::Other,
        },
        "api_retry" => Incoming::Retrying {
            attempt: message["attempt"].as_i64().unwrap_or(0),
            error: text(&message["error"]).unwrap_or_else(|| "unknown".to_owned()),
        },
        _ => Incoming::Other,
    }
}

fn parse_blocks(message: &Value, role: Role) -> Incoming {
    let content = &message["message"]["content"];

    let blocks = match content {
        Value::String(content) => vec![Block::Text(content.clone())],
        Value::Array(content) => content.iter().filter_map(parse_block).collect(),
        _ => Vec::new(),
    };

    Incoming::Blocks {
        role,
        parent_tool_use_id: text(&message["parent_tool_use_id"]),
        blocks,
        replay: message["isReplay"].as_bool().unwrap_or(false),
    }
}

fn parse_block(block: &Value) -> Option<Block> {
    match block["type"].as_str()? {
        "text" => Some(Block::Text(text(&block["text"])?)),
        "thinking" => Some(Block::Thinking(text(&block["thinking"]).unwrap_or_default())),
        "tool_use" => Some(Block::ToolUse {
            id: text(&block["id"])?,
            name: text(&block["name"])?,
            input: block["input"].clone(),
        }),
        "tool_result" => Some(Block::ToolResult {
            tool_use_id: text(&block["tool_use_id"])?,
            content: flatten(&block["content"]),
            is_error: block["is_error"].as_bool().unwrap_or(false),
        }),
        _ => None,
    }
}

/// A tool result's content is text, or a list of blocks of which Loom keeps the text.
fn flatten(content: &Value) -> String {
    match content {
        Value::String(content) => content.clone(),
        Value::Array(blocks) => blocks
            .iter()
            .map(|block| match block["type"].as_str() {
                Some("text") => text(&block["text"]).unwrap_or_default(),
                Some(other) => format!("[{other}]"),
                None => String::new(),
            })
            .collect::<Vec<_>>()
            .join("\n"),
        _ => String::new(),
    }
}

fn parse_stream_event(message: &Value) -> Incoming {
    let event = &message["event"];

    // Sub-agents don't forward deltas, but a host that asked for their text may still see some.
    if !message["parent_tool_use_id"].is_null() || event["type"] != "content_block_delta" {
        return Incoming::Other;
    }

    match (event["delta"]["type"].as_str(), text(&event["delta"]["text"])) {
        (Some("text_delta"), Some(text)) if !text.is_empty() => Incoming::TextDelta { text },
        _ => Incoming::Other,
    }
}

fn parse_control_request(message: &Value) -> Incoming {
    let request = &message["request"];

    let (Some(request_id), Some("can_use_tool"), Some(tool_name)) = (
        text(&message["request_id"]),
        request["subtype"].as_str(),
        text(&request["tool_name"]),
    ) else {
        return Incoming::Other;
    };

    Incoming::PermissionRequest {
        request_id,
        tool_name,
        tool_use_id: text(&request["tool_use_id"]),
        input: request["input"].clone(),
        description: text(&request["description"]),
        suggestions: request["permission_suggestions"]
            .as_array()
            .cloned()
            .unwrap_or_default(),
    }
}

fn text(value: &Value) -> Option<String> {
    value.as_str().map(str::to_owned)
}

pub fn user_message(text: &str) -> Value {
    json!({
        "type": "user",
        "message": { "role": "user", "content": text },
        "parent_tool_use_id": null,
    })
}

pub fn initialize(request_id: &str) -> Value {
    control_request(request_id, json!({ "subtype": "initialize" }))
}

pub fn interrupt(request_id: &str) -> Value {
    control_request(request_id, json!({ "subtype": "interrupt" }))
}

pub fn set_permission_mode(request_id: &str, mode: &str) -> Value {
    control_request(request_id, json!({ "subtype": "set_permission_mode", "mode": mode }))
}

fn control_request(request_id: &str, request: Value) -> Value {
    json!({ "type": "control_request", "request_id": request_id, "request": request })
}

/// Lets the tool call go ahead with `input`. `remember` holds the permission suggestions the user
/// accepted along with it, which Loom only ever grants for this Session.
pub fn allow(request_id: &str, input: &Value, remember: &[Value]) -> Value {
    let mut response = json!({ "behavior": "allow", "updatedInput": input });

    if !remember.is_empty() {
        let for_this_session: Vec<Value> = remember
            .iter()
            .cloned()
            .map(|mut suggestion| {
                if suggestion.get("destination").is_some() {
                    suggestion["destination"] = json!("session");
                }
                suggestion
            })
            .collect();

        response["updatedPermissions"] = json!(for_this_session);
    }

    control_response(request_id, response)
}

pub fn deny(request_id: &str, message: &str) -> Value {
    control_response(request_id, json!({ "behavior": "deny", "message": message }))
}

fn control_response(request_id: &str, response: Value) -> Value {
    json!({
        "type": "control_response",
        "response": { "subtype": "success", "request_id": request_id, "response": response },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_permission_request_is_read_with_its_suggestions() {
        let incoming = parse(&json!({
            "type": "control_request",
            "request_id": "r1",
            "request": {
                "subtype": "can_use_tool",
                "tool_name": "Write",
                "input": { "file_path": "a.txt" },
                "description": "a.txt",
                "permission_suggestions": [{ "type": "setMode", "mode": "acceptEdits", "destination": "session" }],
                "tool_use_id": "toolu_1",
            },
        }));

        let Incoming::PermissionRequest {
            request_id,
            tool_name,
            suggestions,
            ..
        } = incoming
        else {
            panic!("expected a permission request");
        };

        assert_eq!(
            (request_id.as_str(), tool_name.as_str(), suggestions.len()),
            ("r1", "Write", 1)
        );
    }

    #[test]
    fn remembered_permissions_never_leave_the_session() {
        let suggestion = json!({ "type": "addRules", "destination": "localSettings" });

        let response = allow("r1", &json!({}), &[suggestion]);

        assert_eq!(
            response["response"]["response"]["updatedPermissions"][0]["destination"],
            "session"
        );
    }

    #[test]
    fn a_tool_result_made_of_blocks_keeps_its_text() {
        let incoming = parse(&json!({
            "type": "user",
            "message": { "role": "user", "content": [{
                "type": "tool_result",
                "tool_use_id": "toolu_1",
                "content": [{ "type": "text", "text": "one" }, { "type": "image" }, { "type": "text", "text": "two" }],
            }] },
            "parent_tool_use_id": null,
        }));

        let Incoming::Blocks { blocks, .. } = incoming else {
            panic!("expected blocks")
        };

        assert_eq!(
            blocks,
            vec![Block::ToolResult {
                tool_use_id: "toolu_1".into(),
                content: "one\n[image]\ntwo".into(),
                is_error: false
            }]
        );
    }

    #[test]
    fn an_unknown_message_is_ignored() {
        assert_eq!(
            parse(&json!({ "type": "command_lifecycle", "state": "queued" })),
            Incoming::Other
        );
        assert_eq!(
            parse(&json!({ "type": "system", "subtype": "thinking_tokens" })),
            Incoming::Other
        );
        assert_eq!(parse(&json!("not an object")), Incoming::Other);
    }
}
