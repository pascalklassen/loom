use laravel::foundation::ApplicationBuilder;
use laravel::prelude::*;
use laravel::{Application, inertia};

use crate::http::middleware::HandleInertiaRequests;
use crate::routes;
use crate::sessions::SessionHub;

pub fn configure() -> ApplicationBuilder {
    Application::configure()
        .with_migrations(laravel::db::migrations!("database/migrations"))
        .with_schema(laravel::db::schema!("database/schema"))
        .with_routing(|routing, _| {
            routing.web(routes::web::routes).api(routes::api::routes).health("/up");
        })
        .with_ticks(|ticks, _| {
            ticks
                .every(1.minutes(), reap_idle_sessions)
                .name("reap-idle-sessions")
                .when(|host| host.is_server());
        })
        .with_middleware(|middleware, _| {
            middleware.web(|web| {
                web.append(inertia::middleware(HandleInertiaRequests));
            });
        })
}

pub fn create() -> Application {
    configure().create()
}

async fn reap_idle_sessions(hub: Inject<SessionHub>) -> laravel::Result<()> {
    hub.reap_idle().await
}
