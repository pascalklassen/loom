use laravel::config::Section;
use laravel::http::{Next, Request, Response, middleware};

use crate::config::loom::Loom;

/// Routes only a Served Loom has, such as Users and their settings. A Desktop Loom has just the
/// implicit User, so it doesn't know them.
#[middleware]
pub async fn served_only(loom: Section<Loom>, request: Request, next: Next) -> laravel::Result<Response> {
    if !loom.served {
        laravel::abort!(404);
    }

    Ok(next.run(request).await)
}

/// Routes a Served Loom doesn't have, such as installing an Update: it moves to a newer Version
/// with a newer image.
#[middleware]
pub async fn desktop_only(loom: Section<Loom>, request: Request, next: Next) -> laravel::Result<Response> {
    if loom.served {
        laravel::abort!(404);
    }

    Ok(next.run(request).await)
}
