//! Updates: newer Releases of Loom itself. The desktop app finds and downloads them and offers each
//! here; Loom installs one when the user asks and nothing would be cut off, or at once if told to.

use std::sync::Mutex;

use laravel::container::singleton;
use serde::Serialize;
use serde_json::{Value, json};

use crate::models::gate_run::status as gate_status;
use crate::models::release::state as release_state;
use crate::models::session::state as session_state;
use crate::models::{GateRun, Release, Session};
use crate::sessions::SessionHub;

#[derive(Clone, Debug, Serialize)]
pub struct Update {
    pub version: String,
    /// The Release notes, in Markdown.
    pub notes: String,
}

/// What would be cut off if Loom replaced itself now. A Session that Needs you counts: its Claude
/// Code process would end, as `loom stop` warns.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
pub struct UnderWay {
    pub sessions: u64,
    pub gates: u64,
    pub releases: u64,
}

impl UnderWay {
    pub async fn now() -> laravel::Result<Self> {
        Ok(Self {
            sessions: Session::query()
                .filter(Session::state.eq(session_state::WORKING) | Session::state.eq(session_state::NEEDS_YOU))
                .count()
                .await?,
            gates: GateRun::query()
                .filter(GateRun::status.eq(gate_status::RUNNING))
                .count()
                .await?,
            releases: Release::query()
                .filter(Release::state.eq(release_state::GATING) | Release::state.eq(release_state::PUBLISHING))
                .count()
                .await?,
        })
    }

    pub fn is_quiet(&self) -> bool {
        *self == Self::default()
    }
}

type Install = Box<dyn FnOnce() + Send>;

struct Offered {
    update: Update,
    /// Taken when Loom starts installing, so the Update installs once.
    install: Option<Install>,
    /// The user asked to install it once nothing is under way.
    waiting: bool,
}

pub struct Updates {
    offered: Mutex<Option<Offered>>,
}

#[singleton]
async fn updates() -> laravel::Result<Updates> {
    Ok(Updates {
        offered: Mutex::default(),
    })
}

impl Updates {
    /// The desktop app has downloaded `update`; `install` replaces this Loom with it.
    pub async fn offer(&self, update: Update, install: impl FnOnce() + Send + 'static) {
        {
            let mut offered = self.offered.lock().expect("updates");

            // Once installing, this Loom is on its way out and a newer offer changes nothing.
            if offered.as_ref().is_some_and(|offered| offered.install.is_none()) {
                return;
            }

            let waiting = offered.as_ref().is_some_and(|offered| offered.waiting);
            *offered = Some(Offered {
                update,
                install: Some(Box::new(install)),
                waiting,
            });
        }

        announce().await;
    }

    /// Whether the user asked for an Update to install once nothing is under way. Meanwhile Loom
    /// starts no work by itself.
    pub fn is_waiting(&self) -> bool {
        self.offered
            .lock()
            .expect("updates")
            .as_ref()
            .is_some_and(|offered| offered.waiting)
    }

    /// Installs the offered Update now if `now` or nothing is under way, or else once nothing is.
    pub async fn install(&self, now: bool) -> laravel::Result<()> {
        {
            let mut offered = self.offered.lock().expect("updates");
            let Some(offered) = offered.as_mut() else {
                laravel::abort!(404, "There is no Update to install.");
            };
            offered.waiting = true;
        }

        if now || UnderWay::now().await?.is_quiet() {
            self.start_installing();
        }

        announce().await;
        Ok(())
    }

    /// The user would rather keep working than wait for the Update.
    pub async fn put_off(&self) {
        if let Some(offered) = self.offered.lock().expect("updates").as_mut() {
            offered.waiting = false;
        }

        announce().await;
    }

    /// Installs the Update the user is waiting for, if nothing is under way any more.
    pub async fn install_if_waiting_and_quiet(&self) -> laravel::Result<()> {
        if self.is_waiting() && UnderWay::now().await?.is_quiet() {
            self.start_installing();
        }

        Ok(())
    }

    fn start_installing(&self) {
        let install = self
            .offered
            .lock()
            .expect("updates")
            .as_mut()
            .and_then(|offered| offered.install.take());

        if let Some(install) = install {
            install();
        }
    }

    /// The offered Update as pages show it, with what it waits for while the user waits.
    pub async fn shown(&self) -> laravel::Result<Value> {
        let shown = self
            .offered
            .lock()
            .expect("updates")
            .as_ref()
            .map(|offered| (offered.update.clone(), offered.waiting, offered.install.is_none()));

        let Some((update, waiting, installing)) = shown else {
            return Ok(Value::Null);
        };

        let under_way = if waiting && !installing {
            Some(UnderWay::now().await?)
        } else {
            None
        };

        Ok(json!({
            "version": update.version,
            "notes": update.notes,
            "waiting": waiting,
            "installing": installing,
            "under_way": under_way,
        }))
    }
}

async fn announce() {
    if let Ok(hub) = laravel::resolve::<SessionHub>().await {
        hub.changed("loom", 0, None);
    }
}
