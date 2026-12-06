use laravel::foundation::ApplicationBuilder;
use laravel::prelude::*;
use laravel::{Application, inertia, model};

use crate::config::loom::Loom;
use crate::factory::{efforts, maps};
use crate::http::middleware::{HandleInertiaRequests, RequireUser};
use crate::models::User;
use crate::sessions::SessionHub;
use crate::updates::Updates;
use crate::{routes, running};

pub fn configure() -> ApplicationBuilder {
    Application::configure()
        .with_migrations(laravel::db::migrations!("database/migrations"))
        .with_schema(laravel::db::schema!("database/schema"))
        .with_auth(|auth, _| {
            auth.session::<model::Users<User>>();
        })
        // A User stays signed in for about a month, unless they sign out.
        .with_config(|config, _| {
            config.session.lifetime = 30.days().into();
        })
        .with_routing(|routing, _| {
            routing.web(routes::web::routes).api(routes::api::routes).health("/up");
        })
        .with_ticks(|ticks, _| {
            ticks
                .every(1.minutes(), reap_idle_sessions)
                .name("reap-idle-sessions")
                .when(|host| host.is_server());
            ticks
                .every(1.minutes(), efforts::start_held_tickets)
                .name("start-held-tickets")
                .when(|host| host.is_server());
            ticks
                .every(1.minutes(), maps::start_held_decisions)
                .name("start-held-decisions")
                .when(|host| host.is_server());
            ticks
                .every(10.seconds(), install_waiting_update)
                .name("install-waiting-update")
                .when(|host| host.is_server());
            // Written once, at boot: a second Loom on the same home must not take the file back.
            ticks
                .every(365.days(), running::record)
                .name("record-running-loom")
                .immediately()
                .when(|host| host.is_server());
            // Ticks have no shutdown-only form, so this one waits out a year before its final run.
            ticks
                .every(365.days(), running::forget)
                .name("forget-running-loom")
                .when(|host| host.is_server())
                .run_on_shutdown();
        })
        .with_errors(|errors, _| {
            errors.dont_flash(["github_token"]);
        })
        .with_middleware(|middleware, _| {
            middleware.web(|web| {
                web.append(RequireUser);
                web.append(inertia::middleware(HandleInertiaRequests));
            });
        })
}

pub fn create() -> Application {
    configure().create()
}

async fn install_waiting_update(updates: Inject<Updates>) -> laravel::Result<()> {
    if laravel::config().section::<Loom>().served {
        return Ok(());
    }

    updates.install_if_waiting_and_quiet().await
}

async fn reap_idle_sessions(hub: Inject<SessionHub>) -> laravel::Result<()> {
    hub.reap_idle().await
}
