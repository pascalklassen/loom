use serde::Serialize;
use serde_json::{Value, json};

/// The name of the tool Claude Code asks its own questions with. It reaches Loom as a permission
/// request, and its answer goes back as the tool's updated input.
pub const ASK_USER_QUESTION: &str = "AskUserQuestion";

/// The API error an assistant message carries when its Account has no login Anthropic accepts.
pub const AUTHENTICATION_FAILED: &str = "authentication_failed";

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
        /// What the tool did to a file, when it was one of Claude Code's file tools.
        edit: Option<FileEdit>,
    },
}

/// A file Claude Code's Edit, MultiEdit or Write changed.
#[derive(Debug, Clone, PartialEq)]
pub struct FileEdit {
    pub path: String,
    /// The file's contents before, or `None` when the tool created it.
    pub before: Option<String>,
    pub after: String,
    pub hunks: Vec<Hunk>,
}

/// One hunk of a patch, its lines prefixed with `' '`, `-` or `+` as in a unified diff.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Hunk {
    pub old_start: i64,
    pub old_lines: i64,
    pub new_start: i64,
    pub new_lines: i64,
    pub lines: Vec<String>,
}

/// One window of the account's Usage limit: `five_hour`, `seven_day`, or a model's own weekly
/// limit such as `seven_day_fable`.
#[derive(Debug, Clone, PartialEq)]
pub struct UsageWindow {
    pub kind: String,
    /// The share of the window used, in percent. It can pass 100.
    pub used: f64,
    /// When the window starts afresh, in Unix seconds.
    pub resets_at: Option<i64>,
    /// Whether Claude Code stops here unless Usage credits carry it on.
    pub reached: bool,
}

/// Windows Claude Code reports that are not a limit of their own.
const NOT_A_WINDOW: [&str; 2] = ["seven_day_overage_included", "seven_day_oauth_apps"];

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
        /// The API error Claude Code stands this message in for, such as `authentication_failed`.
        error: Option<String>,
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
    /// How much of the account's Usage limit is used, for the windows that changed.
    Usage {
        windows: Vec<UsageWindow>,
        /// Whether Claude Code carries on past a limit on Usage credits.
        on_credits: bool,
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
        "rate_limit_event" => parse_usage(&message["rate_limit_info"]),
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

fn parse_usage(info: &Value) -> Incoming {
    let window = |kind: &str, window: &Value| UsageWindow {
        kind: kind.to_owned(),
        used: percent(window["utilization"].as_f64().unwrap_or_default() * 100.0),
        resets_at: window["resetsAt"].as_i64(),
        reached: window["status"] == "rejected",
    };

    let windows = match info["unifiedWindows"].as_object() {
        Some(windows) => windows
            .iter()
            .filter(|(kind, _)| kind.starts_with("five_hour") || kind.starts_with("seven_day"))
            .filter(|(kind, _)| !NOT_A_WINDOW.contains(&kind.as_str()))
            // A window with no share used is one the account doesn't have.
            .filter(|(_, window)| window["utilization"].is_number() || window["status"] == "rejected")
            .map(|(kind, value)| window(kind, value))
            .collect(),
        // An older Claude Code reports only the window that limits the account now.
        None => match info["rateLimitType"].as_str() {
            Some(kind) if !NOT_A_WINDOW.contains(&kind) && kind != "overage" => {
                let mut limiting = window(kind, info);

                if limiting.reached && info["utilization"].is_null() {
                    limiting.used = 100.0;
                }

                vec![limiting]
            }
            _ => Vec::new(),
        },
    };

    Incoming::Usage {
        windows,
        on_credits: info["isUsingOverage"].as_bool().unwrap_or(false),
    }
}

/// The windows in Claude Code's answer to `get_usage`, which counts in percent and dates in text.
pub fn usage_windows(response: &Value) -> Vec<UsageWindow> {
    let limits = &response["rate_limits"];
    let window = |kind: String, window: &Value| {
        Some(UsageWindow {
            kind,
            used: percent(window["utilization"].as_f64()?),
            resets_at: window["resets_at"]
                .as_str()
                .and_then(|at| at.parse::<laravel::time::Timestamp>().ok())
                .map(|at| at.as_second()),
            reached: false,
        })
    };

    let mut windows: Vec<UsageWindow> = ["five_hour", "seven_day"]
        .into_iter()
        .filter_map(|kind| window(kind.to_owned(), &limits[kind]))
        .collect();

    for scoped in limits["model_scoped"].as_array().into_iter().flatten() {
        if let Some(name) = scoped["display_name"].as_str() {
            windows.extend(window(format!("seven_day_{}", name.to_lowercase()), scoped));
        }
    }

    for window in &mut windows {
        window.reached = window.used >= 100.0;
    }

    windows
}

fn percent(value: f64) -> f64 {
    (value * 10.0).round() / 10.0
}

fn parse_blocks(message: &Value, role: Role) -> Incoming {
    let content = &message["message"]["content"];

    let mut blocks = match content {
        Value::String(content) => vec![Block::Text(content.clone())],
        Value::Array(content) => content.iter().filter_map(parse_block).collect(),
        _ => Vec::new(),
    };

    // Claude Code reports what a tool did beside its result, on the message rather than the block,
    // so it can only be told apart when the message carries one result.
    if let [Block::ToolResult { edit, .. }] = blocks.as_mut_slice() {
        *edit = file_edit(&message["tool_use_result"]);
    }

    Incoming::Blocks {
        role,
        parent_tool_use_id: text(&message["parent_tool_use_id"]),
        blocks,
        replay: message["isReplay"].as_bool().unwrap_or(false),
        error: text(&message["error"]),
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
            edit: None,
        }),
        _ => None,
    }
}

/// Reads what Write, MultiEdit or Edit report having done to a file.
fn file_edit(result: &Value) -> Option<FileEdit> {
    let path = text(&result["filePath"])?;

    let (before, after) = match result["type"].as_str() {
        Some("create") => (None, text(&result["content"])?),
        Some("update") => (Some(text(&result["originalFile"])?), text(&result["content"])?),
        Some(_) => return None,
        None if result["edits"].is_array() => {
            let original = text(&result["originalFileContents"]).or_else(|| text(&result["originalFile"]))?;
            let mut after = original.clone();

            for edit in result["edits"].as_array()? {
                after = replace(
                    &after,
                    edit["old_string"].as_str()?,
                    edit["new_string"].as_str()?,
                    edit["replace_all"].as_bool().unwrap_or(false),
                );
            }

            (Some(original), after)
        }
        None => {
            let original = text(&result["originalFile"]);
            let after = replace(
                original.as_deref().unwrap_or_default(),
                result["oldString"].as_str()?,
                result["newString"].as_str()?,
                result["replaceAll"].as_bool().unwrap_or(false),
            );

            (original, after)
        }
    };

    let mut hunks: Vec<Hunk> = match &result["structuredPatch"] {
        Value::Array(hunks) => hunks.iter().map(hunk).collect::<Option<_>>()?,
        _ => Vec::new(),
    };

    // A Write that creates a file reports no patch: all of it is new.
    if hunks.is_empty() && before.is_none() && !after.is_empty() {
        hunks.push(added(&after));
    }

    Some(FileEdit {
        path,
        before,
        after,
        hunks,
    })
}

fn replace(contents: &str, old: &str, new: &str, all: bool) -> String {
    if all {
        contents.replace(old, new)
    } else {
        contents.replacen(old, new, 1)
    }
}

fn hunk(hunk: &Value) -> Option<Hunk> {
    Some(Hunk {
        old_start: hunk["oldStart"].as_i64()?,
        old_lines: hunk["oldLines"].as_i64()?,
        new_start: hunk["newStart"].as_i64()?,
        new_lines: hunk["newLines"].as_i64()?,
        lines: hunk["lines"].as_array()?.iter().map(text).collect::<Option<_>>()?,
    })
}

fn added(contents: &str) -> Hunk {
    let mut lines: Vec<String> = contents.lines().map(|line| format!("+{line}")).collect();
    let new_lines = lines.len() as i64;

    if !contents.ends_with('\n') {
        lines.push("\\ No newline at end of file".to_owned());
    }

    Hunk {
        old_start: 0,
        old_lines: 0,
        new_start: 1,
        new_lines,
        lines,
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

/// Asks how much of the Usage limit is used. Claude Code asks Anthropic with the user's login.
pub fn get_usage(request_id: &str) -> Value {
    control_request(
        request_id,
        json!({ "subtype": "get_usage", "skip_behaviors": true, "detached": true }),
    )
}

pub fn interrupt(request_id: &str) -> Value {
    control_request(request_id, json!({ "subtype": "interrupt" }))
}

pub fn set_permission_mode(request_id: &str, mode: &str) -> Value {
    control_request(request_id, json!({ "subtype": "set_permission_mode", "mode": mode }))
}

/// Switches the running conversation to `model`, or back to Claude Code's default with `None`.
pub fn set_model(request_id: &str, model: Option<&str>) -> Value {
    control_request(request_id, json!({ "subtype": "set_model", "model": model }))
}

/// Sets the running conversation's Reasoning level, which Claude Code calls its effort.
pub fn set_reasoning_level(request_id: &str, level: &str) -> Value {
    control_request(
        request_id,
        json!({ "subtype": "apply_flag_settings", "settings": { "effortLevel": level } }),
    )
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
                is_error: false,
                edit: None,
            }]
        );
    }

    #[test]
    fn an_assistant_message_names_the_api_error_it_stands_in_for() {
        let incoming = parse(&json!({
            "type": "assistant",
            "message": { "role": "assistant", "content": [{ "type": "text", "text": "Not logged in · Please run /login" }] },
            "parent_tool_use_id": null,
            "error": "authentication_failed",
        }));

        let Incoming::Blocks { error, .. } = incoming else {
            panic!("expected blocks")
        };

        assert_eq!(error.as_deref(), Some(AUTHENTICATION_FAILED));
    }

    fn tool_result_with(tool_use_result: Value) -> Option<FileEdit> {
        let incoming = parse(&json!({
            "type": "user",
            "message": { "role": "user", "content": [{
                "type": "tool_result", "tool_use_id": "toolu_1", "content": "done",
            }] },
            "parent_tool_use_id": null,
            "tool_use_result": tool_use_result,
        }));

        let Incoming::Blocks { mut blocks, .. } = incoming else {
            panic!("expected blocks")
        };

        match blocks.pop() {
            Some(Block::ToolResult { edit, .. }) => edit,
            other => panic!("expected a tool result, got {other:?}"),
        }
    }

    fn hunk(old: (i64, i64), new: (i64, i64), lines: &[&str]) -> Hunk {
        Hunk {
            old_start: old.0,
            old_lines: old.1,
            new_start: new.0,
            new_lines: new.1,
            lines: lines.iter().map(|line| line.to_string()).collect(),
        }
    }

    // The shapes below are as Claude Code 2.1.336 reports them, but for MultiEdit, which it no
    // longer has: older Transcripts may still hold one.
    #[test]
    fn an_edit_yields_the_file_before_and_after_with_its_patch() {
        let edit = tool_result_with(json!({
            "filePath": "/repo/edit.txt",
            "oldString": "beta",
            "newString": "BETA",
            "originalFile": "alpha\nbeta\ngamma\nbeta\n",
            "structuredPatch": [{ "oldStart": 1, "oldLines": 4, "newStart": 1, "newLines": 4,
                "lines": [" alpha", "-beta", "+BETA", " gamma", " beta"] }],
            "userModified": false,
            "replaceAll": false,
        }));

        assert_eq!(
            edit,
            Some(FileEdit {
                path: "/repo/edit.txt".into(),
                before: Some("alpha\nbeta\ngamma\nbeta\n".into()),
                after: "alpha\nBETA\ngamma\nbeta\n".into(),
                hunks: vec![hunk((1, 4), (1, 4), &[" alpha", "-beta", "+BETA", " gamma", " beta"])],
            })
        );
    }

    #[test]
    fn an_edit_that_replaces_all_changes_every_occurrence() {
        let edit = tool_result_with(json!({
            "filePath": "/repo/edit.txt",
            "oldString": "beta",
            "newString": "BETA",
            "originalFile": "beta\nbeta\n",
            "structuredPatch": [{ "oldStart": 1, "oldLines": 2, "newStart": 1, "newLines": 2,
                "lines": ["-beta", "-beta", "+BETA", "+BETA"] }],
            "replaceAll": true,
        }))
        .unwrap();

        assert_eq!(edit.after, "BETA\nBETA\n");
    }

    #[test]
    fn a_multi_edit_applies_its_edits_in_order() {
        let edit = tool_result_with(json!({
            "filePath": "/repo/multi.txt",
            "edits": [
                { "old_string": "two", "new_string": "TWO", "replace_all": false },
                { "old_string": "TWO", "new_string": "2", "replace_all": false },
                { "old_string": "four", "new_string": "FOUR", "replace_all": false },
            ],
            "originalFileContents": "one\ntwo\nthree\nfour\n",
            "structuredPatch": [{ "oldStart": 1, "oldLines": 4, "newStart": 1, "newLines": 4,
                "lines": [" one", "-two", "+2", " three", "-four", "+FOUR"] }],
        }));

        assert_eq!(
            edit,
            Some(FileEdit {
                path: "/repo/multi.txt".into(),
                before: Some("one\ntwo\nthree\nfour\n".into()),
                after: "one\n2\nthree\nFOUR\n".into(),
                hunks: vec![hunk(
                    (1, 4),
                    (1, 4),
                    &[" one", "-two", "+2", " three", "-four", "+FOUR"]
                )],
            })
        );
    }

    #[test]
    fn a_write_that_creates_a_file_shows_it_as_added_lines() {
        let edit = tool_result_with(json!({
            "type": "create",
            "filePath": "/repo/created.txt",
            "content": "fresh\nfile\n",
            "structuredPatch": [],
            "originalFile": null,
            "userModified": false,
        }));

        assert_eq!(
            edit,
            Some(FileEdit {
                path: "/repo/created.txt".into(),
                before: None,
                after: "fresh\nfile\n".into(),
                hunks: vec![hunk((0, 0), (1, 2), &["+fresh", "+file"])],
            })
        );
    }

    #[test]
    fn a_write_that_overwrites_a_file_keeps_only_what_changed() {
        let edit = tool_result_with(json!({
            "type": "update",
            "filePath": "/repo/over.txt",
            "content": "new first\nkeep\nnew last\n",
            "structuredPatch": [{ "oldStart": 1, "oldLines": 3, "newStart": 1, "newLines": 3,
                "lines": ["-old first", "+new first", " keep", "-old last", "+new last"] }],
            "originalFile": "old first\nkeep\nold last\n",
            "userModified": false,
        }));

        assert_eq!(
            edit,
            Some(FileEdit {
                path: "/repo/over.txt".into(),
                before: Some("old first\nkeep\nold last\n".into()),
                after: "new first\nkeep\nnew last\n".into(),
                hunks: vec![hunk(
                    (1, 3),
                    (1, 3),
                    &["-old first", "+new first", " keep", "-old last", "+new last"]
                )],
            })
        );
    }

    #[test]
    fn a_tool_result_in_a_shape_loom_doesnt_know_has_no_edit() {
        let read = json!({ "type": "text", "file": { "filePath": "/repo/a.txt", "content": "a\n" } });

        assert_eq!(tool_result_with(read), None);
        assert_eq!(
            tool_result_with(json!({ "filePath": "/repo/a.txt", "oldString": 1 })),
            None
        );
        assert_eq!(tool_result_with(json!("Error: file not found")), None);
        assert_eq!(tool_result_with(Value::Null), None);
    }

    #[test]
    fn a_message_with_several_tool_results_attaches_no_edit() {
        let incoming = parse(&json!({
            "type": "user",
            "message": { "role": "user", "content": [
                { "type": "tool_result", "tool_use_id": "toolu_1", "content": "a" },
                { "type": "tool_result", "tool_use_id": "toolu_2", "content": "b" },
            ] },
            "tool_use_result": { "type": "create", "filePath": "/a", "content": "a\n", "originalFile": null },
        }));

        let Incoming::Blocks { blocks, .. } = incoming else {
            panic!("expected blocks")
        };

        assert!(
            blocks
                .iter()
                .all(|block| matches!(block, Block::ToolResult { edit: None, .. }))
        );
    }

    #[test]
    fn a_usage_report_reads_each_window_as_a_percentage() {
        let incoming = parse(&json!({
            "type": "rate_limit_event",
            "rate_limit_info": {
                "status": "allowed", "resetsAt": 1796310000, "rateLimitType": "five_hour",
                "isUsingOverage": false,
                "unifiedWindows": {
                    "five_hour": { "utilization": 0.88, "resetsAt": 1796310000, "status": "allowed" },
                    "seven_day": { "utilization": 0.12, "resetsAt": 1796688000, "status": "allowed" },
                    "seven_day_overage_included": { "utilization": 0.5, "resetsAt": 1796688000 },
                    "seven_day_sonnet": { "utilization": null, "resetsAt": null },
                },
            },
        }));

        assert_eq!(
            incoming,
            Incoming::Usage {
                windows: vec![
                    UsageWindow {
                        kind: "five_hour".into(),
                        used: 88.0,
                        resets_at: Some(1796310000),
                        reached: false
                    },
                    UsageWindow {
                        kind: "seven_day".into(),
                        used: 12.0,
                        resets_at: Some(1796688000),
                        reached: false
                    },
                ],
                on_credits: false,
            }
        );
    }

    #[test]
    fn a_usage_report_without_windows_reads_the_limiting_one() {
        let incoming = parse(&json!({
            "type": "rate_limit_event",
            "rate_limit_info": { "status": "rejected", "resetsAt": 1796310000, "rateLimitType": "five_hour", "isUsingOverage": true },
        }));

        assert_eq!(
            incoming,
            Incoming::Usage {
                windows: vec![UsageWindow {
                    kind: "five_hour".into(),
                    used: 100.0,
                    resets_at: Some(1796310000),
                    reached: true
                }],
                on_credits: true,
            }
        );
    }

    #[test]
    fn asked_for_usage_claude_code_answers_in_percent_with_model_limits_apart() {
        let windows = usage_windows(&json!({
            "rate_limits_available": true,
            "rate_limits": {
                "five_hour": { "utilization": 42, "resets_at": "2026-12-03T18:00:00Z" },
                "seven_day": { "utilization": 7, "resets_at": "2026-12-08T00:00:00Z" },
                "seven_day_opus": null,
                "model_scoped": [{ "display_name": "Fable", "utilization": 30, "resets_at": "2026-12-08T00:00:00Z" }],
            },
        }));

        assert_eq!(
            windows,
            vec![
                UsageWindow {
                    kind: "five_hour".into(),
                    used: 42.0,
                    resets_at: Some(1796320800),
                    reached: false
                },
                UsageWindow {
                    kind: "seven_day".into(),
                    used: 7.0,
                    resets_at: Some(1796688000),
                    reached: false
                },
                UsageWindow {
                    kind: "seven_day_fable".into(),
                    used: 30.0,
                    resets_at: Some(1796688000),
                    reached: false
                },
            ]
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
