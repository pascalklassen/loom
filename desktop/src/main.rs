//! The installed Loom: Loom's own server, run in this process and shown in a window of its own,
//! with a tray icon that keeps it and its Sessions running while the window is closed (ADR 0005).
//!
//! A debug build is Loom from the checkout in a window: it reads the checkout's `.env` and neither
//! migrates nor looks for Updates.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod console;
mod updates;

use std::process::ExitCode;
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use app::http::middleware::DESKTOP_MARKER;
use app::installation::Installation;
use app::models::Session;
use app::models::session::state;
use laravel::Application;
use laravel::config::Env;
use tauri::menu::{CheckMenuItem, Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use updates::Downloaded;

const WINDOW: &str = "main";

/// Whether this process has a console to raise Ctrl+C on, so its server can stop gracefully.
static HAS_CONSOLE: OnceLock<bool> = OnceLock::new();

/// What the server leaves behind once it has stopped: an Update to install, if the user asked.
static DOWNLOADED: OnceLock<Arc<Downloaded>> = OnceLock::new();

fn main() -> ExitCode {
    let installation = (!cfg!(debug_assertions)).then(installation);

    if let Some(installation) = &installation {
        HAS_CONSOLE.get_or_init(console::attach_hidden);
        console::write_output_to(&installation.log());

        if let Err(error) = prepare(installation) {
            console::alert(&format!(
                "Loom couldn't start: {error}\n\nWhat it wrote is in {}.",
                installation.log().display()
            ));
            return ExitCode::FAILURE;
        }
    }

    let application = match server(installation.as_ref()) {
        Ok(application) => application,
        Err(error) => {
            console::alert(&format!("Loom couldn't start: {error}"));
            return ExitCode::FAILURE;
        }
    };
    let _logs = application.init_logging();

    match run(application, installation.is_some()) {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            console::alert(&format!("Loom's window couldn't open: {error}"));
            ExitCode::FAILURE
        }
    }
}

/// The installation this program was installed into, beside its own executable.
fn installation() -> Installation {
    let exe = std::env::current_exe().expect("the path of this program");

    Installation::at(exe.parent().expect("the program's folder").to_path_buf())
}

/// Before a Version first serves: keeps a copy of the database, then migrates it.
fn prepare(installation: &Installation) -> Result<(), String> {
    let error = |error: std::io::Error| error.to_string();

    if let Some(backup) = installation.back_up_for(env!("CARGO_PKG_VERSION")).map_err(error)? {
        println!("Loom copied its database to {} before migrating it.", backup.display());
    }

    let migrated = std::process::Command::new(installation.cli())
        .args(["migrate", "--force"])
        .output()
        .map_err(error)?;

    print!("{}", String::from_utf8_lossy(&migrated.stdout));
    eprint!("{}", String::from_utf8_lossy(&migrated.stderr));

    if migrated.status.success() {
        Ok(())
    } else {
        Err("its database didn't migrate".to_owned())
    }
}

fn server(installation: Option<&Installation>) -> Result<Application, String> {
    let mut builder = app::configure();

    if let Some(installation) = installation {
        let mut env = installation.env().map_err(|error| error.to_string())?;

        if HAS_CONSOLE.get().copied().unwrap_or(false) {
            env.push(("LOOM_DETACHED", "true".to_owned()));
        }

        builder = builder.replace_env(Env::from_iter(env));
    }

    builder.try_create().map_err(|error| error.to_string())
}

fn run(application: Application, installed: bool) -> tauri::Result<()> {
    let port = application.config().server.port;
    let url = format!("http://127.0.0.1:{port}");
    let downloaded = Arc::clone(DOWNLOADED.get_or_init(Arc::default));

    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show(app)))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init());

    if installed {
        builder = builder
            .plugin(tauri_plugin_autostart::Builder::new().build())
            .plugin(tauri_plugin_updater::Builder::new().build());
    }

    builder
        .setup(move |tauri| {
            let handle = tauri.handle().clone();

            open_window(&handle)?;
            tray(&handle, application.clone(), installed)?;

            tauri::async_runtime::spawn(serve(handle.clone(), application.clone(), port));
            tauri::async_runtime::spawn(show_loom_once_it_answers(handle.clone(), url, port));

            if installed {
                tauri::async_runtime::spawn(updates::keep_checking(handle, application, downloaded));
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the window keeps Loom running in the tray; Quit there stops it.
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .build(tauri::generate_context!())?
        .run(|_, event| {
            if let RunEvent::ExitRequested { code: None, api, .. } = event {
                api.prevent_exit();
            }
        });

    Ok(())
}

/// Serves Loom until it is shut down, then installs the Update the user asked for, or exits.
async fn serve(app: AppHandle, application: Application, port: u16) {
    if let Err(error) = application.serve(("127.0.0.1", port)).await {
        tracing::error!("Loom's server stopped: {error}");
        console::alert(&format!("Loom's server stopped: {error}"));
    }

    finish(&app);
}

fn finish(app: &AppHandle) {
    if let Some(downloaded) = DOWNLOADED.get() {
        downloaded.install_if_asked();
    }

    app.exit(0);
}

/// Stops Loom: gracefully through Ctrl+C when this process has a console of its own, which cuts
/// its Sessions off as `loom stop` does, or at once when it doesn't.
pub fn shut_down(app: &AppHandle) {
    if HAS_CONSOLE.get().copied().unwrap_or(false) {
        app::running::interrupt_itself();
    } else {
        finish(app);
    }
}

/// The window's user agent, marked so Loom's server can tell its pages they're in the desktop app.
/// Tauri can only replace WebView2's agent, so this keeps the shape of the one it replaces.
fn user_agent() -> String {
    format!(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0 {DESKTOP_MARKER}/{}",
        env!("CARGO_PKG_VERSION")
    )
}

fn open_window(app: &AppHandle) -> tauri::Result<()> {
    WebviewWindowBuilder::new(app, WINDOW, WebviewUrl::App("index.html".into()))
        .title("Loom")
        .inner_size(1280.0, 840.0)
        .min_inner_size(720.0, 480.0)
        .user_agent(&user_agent())
        // Tauri's own handler would take drag and drop away from the page.
        .disable_drag_drop_handler()
        .on_navigation(|url| {
            let local = is_loom(url);

            if !local {
                open_in_browser(url);
            }

            local
        })
        // Links that open a new window, such as a Release's page on GitHub, open in the browser.
        .on_new_window(|url, _| {
            open_in_browser(&url);
            NewWindowResponse::Deny
        })
        .build()?;

    Ok(())
}

fn is_loom(url: &tauri::Url) -> bool {
    matches!(url.host_str(), Some("127.0.0.1" | "localhost" | "tauri.localhost")) || url.scheme() == "tauri"
}

fn open_in_browser(url: &tauri::Url) {
    if let Err(error) = tauri_plugin_opener::open_url(url.as_str(), None::<&str>) {
        tracing::warn!("Loom couldn't open {url} in the browser: {error}");
    }
}

/// Moves the window from its loading page to Loom once the server takes connections.
async fn show_loom_once_it_answers(app: AppHandle, url: String, port: u16) {
    while tokio::net::TcpStream::connect(("127.0.0.1", port)).await.is_err() {
        tokio::time::sleep(Duration::from_millis(100)).await;
    }

    if let (Some(window), Ok(url)) = (app.get_webview_window(WINDOW), url.parse()) {
        let _ = window.navigate(url);
    }
}

fn show(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(WINDOW) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn tray(app: &AppHandle, application: Application, installed: bool) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Open Loom", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "quit", "Quit Loom", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open])?;

    // Only an installed Loom can start with Windows: a debug build lives in the checkout.
    if installed {
        let starts = app.autolaunch().is_enabled().unwrap_or(false);
        let autostart = CheckMenuItem::with_id(app, "autostart", "Start with Windows", true, starts, None::<&str>)?;
        menu.append(&autostart)?;
    }

    menu.append(&quit_item)?;

    let mut tray = TrayIconBuilder::with_id("loom")
        .tooltip("Loom")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| match event.id().as_ref() {
            "open" => show(app),
            "autostart" => toggle_autostart(app, &menu),
            "quit" => {
                tauri::async_runtime::spawn(quit(app.clone(), application.clone()));
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }

    tray.build(app)?;
    Ok(())
}

fn toggle_autostart(app: &AppHandle, menu: &Menu<tauri::Wry>) {
    let autolaunch = app.autolaunch();
    let enabled = autolaunch.is_enabled().unwrap_or(false);
    let changed = if enabled {
        autolaunch.disable()
    } else {
        autolaunch.enable()
    };

    if let Err(error) = changed {
        tracing::warn!("Loom couldn't change whether it starts with Windows: {error}");
    }

    if let Some(item) = menu.get("autostart").and_then(|item| item.as_check_menuitem().cloned()) {
        let _ = item.set_checked(autolaunch.is_enabled().unwrap_or(false));
    }
}

/// Quits Loom, asking first when that would cut a Session off, as `loom stop` does.
async fn quit(app: AppHandle, application: Application) {
    let busy = application.scope(busy_sessions).await.unwrap_or(0);

    if busy > 0 && !confirm_quit(&app, busy).await {
        return;
    }

    shut_down(&app);
}

async fn busy_sessions() -> laravel::Result<u64> {
    Session::query()
        .filter(Session::state.eq(state::WORKING) | Session::state.eq(state::NEEDS_YOU))
        .count()
        .await
}

async fn confirm_quit(app: &AppHandle, busy: u64) -> bool {
    let sessions = if busy == 1 {
        "1 Session is".to_owned()
    } else {
        format!("{busy} Sessions are")
    };
    let (answer, answered) = tokio::sync::oneshot::channel();

    show(app);
    app.dialog()
        .message(format!(
            "{sessions} Working or Needs you. Quitting cuts them off: they become Interrupted and continue with your next message."
        ))
        .title("Quit Loom?")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(
            "Quit".to_owned(),
            "Keep running".to_owned(),
        ))
        .show(move |quit| {
            let _ = answer.send(quit);
        });

    answered.await.unwrap_or(false)
}
