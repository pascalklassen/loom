//! Loom's MCP server, which Claude Code reaches over HTTP. It offers each Session the handoff
//! tools of its kind, speaking just enough JSON-RPC for tools.

use laravel::prelude::*;
use serde_json::{Value, json};

use crate::factory::handoffs;
use crate::models::Session;

pub async fn store(Params(token): Params<String>, request: Request) -> laravel::Result<Response> {
    let Some(session) = Session::first_where(Session::mcp_token.eq(&token)).await? else {
        laravel::abort!(404);
    };

    let message: Value = request.json()?;
    let id = message["id"].clone();

    // A notification carries no id and expects no answer.
    if id.is_null() {
        return Ok(StatusCode::ACCEPTED.into_response());
    }

    let result = match message["method"].as_str().unwrap_or_default() {
        "initialize" => json!({
            "protocolVersion": message["params"]["protocolVersion"].as_str().unwrap_or("2025-06-18"),
            "capabilities": { "tools": {} },
            "serverInfo": { "name": "loom", "version": env!("CARGO_PKG_VERSION") },
            "instructions": "Loom's handoff tools. Whatever must be published, merged or shown to the user for a \
                decision goes through these; after calling one, end your turn.",
        }),
        "ping" => json!({}),
        "tools/list" => json!({ "tools": handoffs::definitions(&session).await? }),
        "tools/call" => {
            let name = message["params"]["name"].as_str().unwrap_or_default();
            let outcome = handoffs::call(&session, name, &message["params"]["arguments"]).await;

            json!({ "content": [{ "type": "text", "text": outcome.text }], "isError": outcome.is_error })
        }
        method => {
            let error = json!({ "code": -32601, "message": format!("Loom has no method `{method}`") });

            return Ok(Json(json!({ "jsonrpc": "2.0", "id": id, "error": error })).into_response());
        }
    };

    Ok(Json(json!({ "jsonrpc": "2.0", "id": id, "result": result })).into_response())
}
