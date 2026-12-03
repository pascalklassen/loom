use laravel::prelude::*;

use crate::http::handlers::mcp;

pub fn routes(route: &mut Router) {
    route.post("/mcp/{token}", mcp::store);
    // Loom answers each request in full, so it offers no stream to listen on.
    route.get("/mcp/{token}", async || StatusCode::METHOD_NOT_ALLOWED);

    route.fallback(async || laravel::abort(404));
}
