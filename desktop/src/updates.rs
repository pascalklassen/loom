//! Finds Updates on GitHub, downloads each one, and offers it to the server, which installs it when
//! the user says so (ADR 0005).

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use app::updates::{Update, Updates};
use laravel::Application;
use tauri::AppHandle;
use tauri_plugin_updater::UpdaterExt;

const EVERY: Duration = Duration::from_secs(6 * 60 * 60);

/// The downloaded Update, and whether the user asked for it to be installed.
#[derive(Default)]
pub struct Downloaded {
    update: Mutex<Option<(tauri_plugin_updater::Update, Vec<u8>)>>,
    installing: AtomicBool,
}

impl Downloaded {
    /// Runs the downloaded installer, if the user asked for it. On Windows this ends the process.
    pub fn install_if_asked(&self) {
        if !self.installing.load(Ordering::SeqCst) {
            return;
        }

        if let Some((update, bytes)) = self.update.lock().expect("downloaded update").take()
            && let Err(error) = update.install(bytes)
        {
            tracing::error!("The Update didn't install: {error}");
        }
    }
}

pub async fn keep_checking(app: AppHandle, application: Application, downloaded: Arc<Downloaded>) {
    loop {
        if let Err(error) = check(&app, &application, &downloaded).await {
            // Offline, or GitHub didn't answer: the next check tries again.
            tracing::warn!("Loom couldn't check for an Update: {error}");
        }

        tokio::time::sleep(EVERY).await;
    }
}

async fn check(
    app: &AppHandle,
    application: &Application,
    downloaded: &Arc<Downloaded>,
) -> tauri_plugin_updater::Result<()> {
    let Some(update) = app.updater()?.check().await? else {
        return Ok(());
    };

    let already = downloaded
        .update
        .lock()
        .expect("downloaded update")
        .as_ref()
        .is_some_and(|(held, _)| held.version == update.version);

    if already {
        return Ok(());
    }

    let bytes = update.download(|_, _| {}, || {}).await?;
    let offered = Update {
        version: update.version.clone(),
        notes: update.body.clone().unwrap_or_default(),
    };
    *downloaded.update.lock().expect("downloaded update") = Some((update, bytes));

    let app = app.clone();
    let downloaded = Arc::clone(downloaded);
    let install = move || {
        downloaded.installing.store(true, Ordering::SeqCst);

        // Lets the answer to the user's click reach the page before Loom starts shutting down.
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_millis(100)).await;
            crate::shut_down(&app);
        });
    };

    application
        .scope(async || {
            if let Ok(updates) = laravel::resolve::<Updates>().await {
                updates.offer(offered, install).await;
            }
        })
        .await;

    Ok(())
}
