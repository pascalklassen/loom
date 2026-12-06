use std::process::ExitCode;

use app::installation::Installation;
use laravel::config::Env;

// mimalloc handles a server's many small, short-lived allocations across threads faster than the system allocator...
#[global_allocator]
static GLOBAL: mimalloc::MiMalloc = mimalloc::MiMalloc;

fn main() -> ExitCode {
    let Some(installation) = Installation::of_this_cli().filter(|_| !is_served()) else {
        return app::configure().run();
    };

    // An installed Loom serves only inside the desktop app, so `loom` alone, or `loom serve`,
    // opens that.
    let command = std::env::args_os().nth(1);

    if command.is_none() || command.is_some_and(|command| command == "serve") {
        return match installation.open_desktop_app() {
            Ok(_) => ExitCode::SUCCESS,
            Err(error) => {
                eprintln!("Loom's desktop app didn't start: {error}");
                ExitCode::FAILURE
            }
        };
    }

    match installation.env() {
        Ok(env) => app::configure().replace_env(Env::from_iter(env)).run(),
        Err(error) => {
            eprintln!("Loom couldn't read its home, {}: {error}", installation.home.display());
            ExitCode::FAILURE
        }
    }
}

/// A Served Loom runs headless, so it never opens or acts as the desktop app.
fn is_served() -> bool {
    std::env::var("LOOM_SERVED").is_ok_and(|served| matches!(served.trim(), "true" | "1"))
}
