use std::sync::atomic::{AtomicBool, Ordering};

use laravel::inertia::{self, Props, props};
use laravel::prelude::*;
use serde_json::{Value, json};

use crate::config::loom::Loom;
use crate::defender::Defender;
use crate::factory::efforts;
use crate::factory::triage::TriageCounts;
use crate::models::draft::status as draft_status;
use crate::models::effort::stage;
use crate::models::session::{kind, state};
use crate::models::{Draft, Effort, Profile, Project, Session, User};
use crate::sessions::{Logins, SessionHub};
use crate::updates::Updates;

pub struct HandleInertiaRequests;

/// What the desktop app adds to its window's user agent.
pub const DESKTOP_MARKER: &str = "Loom-Desktop";

/// Whether this process has already marked the Sessions a restart cut off.
static RECOVERED: AtomicBool = AtomicBool::new(false);

impl inertia::Middleware for HandleInertiaRequests {
    async fn share(&self, request: &Request) -> laravel::Result<Props> {
        if !RECOVERED.swap(true, Ordering::SeqCst) {
            laravel::resolve::<SessionHub>()
                .await?
                .interrupt_all_after_restart()
                .await?;
        }

        let loom = laravel::config().section::<Loom>().clone();
        let Some(user) = request.user::<User>().await? else {
            return Ok(props! {
                name => laravel::config().app.name.clone(),
                shell => shell(request),
                loom => json!({ "version": loom.version(), "served": loom.served }),
            });
        };

        let hub = laravel::resolve::<SessionHub>().await?;
        let profiles = Profile::of(user.id).await?;
        let current = profiles.iter().find(|profile| profile.current);

        let logins = laravel::resolve::<Logins>().await?;

        for profile in &profiles {
            hub.ask_for_usage(Some(profile));
            logins.ask(Some(profile));
        }

        // Without a Current Profile a Desktop Loom runs Claude Code under the config dir it started
        // with. A Served Loom runs nothing then, and the server's own login is none of the User's.
        let shown = match current {
            Some(profile) => Some(Some(profile.id)),
            None if loom.served => None,
            None => {
                hub.ask_for_usage(None);
                logins.ask(None);
                Some(None)
            }
        };

        Ok(props! {
            name => laravel::config().app.name.clone(),
            shell => shell(request),
            sidebar => sidebar(&user).await?,
            usage => shown.map(|profile_id| hub.usage(profile_id)),
            login => shown.map(|profile_id| logins.login(profile_id)),
            profiles => switcher(&profiles, &hub, &logins),
            user => json!({ "name": user.name }),
            loom => loom_status(&loom).await?,
        })
    }

    fn error_page(&self) -> Option<&str> {
        Some("Error")
    }
}

/// The running Loom's Version, the Update on offer, and the Defender exclusions Loom offers. A
/// Served Loom has neither.
async fn loom_status(loom: &Loom) -> laravel::Result<Value> {
    if loom.served {
        return Ok(json!({ "version": loom.version(), "served": true }));
    }

    Ok(json!({
        "version": loom.version(),
        "served": false,
        "update": laravel::resolve::<Updates>().await?.shown().await?,
        "defender": laravel::resolve::<Defender>().await?.shown().await?,
    }))
}

/// The desktop app's window marks its user agent, since any browser can open the same server.
fn shell(request: &Request) -> &'static str {
    match request.header("user-agent") {
        Some(agent) if agent.contains(DESKTOP_MARKER) => "desktop",
        _ => "browser",
    }
}

/// The User's Profiles, each with the Usage limit and login Loom last heard of, for the Profile switcher.
fn switcher(profiles: &[Profile], hub: &SessionHub, logins: &Logins) -> Value {
    profiles
        .iter()
        .map(|profile| {
            json!({
                "id": profile.id,
                "name": profile.name,
                "current": profile.current,
                "usage": hub.usage(Some(profile.id)),
                "login": logins.login(Some(profile.id)),
            })
        })
        .collect()
}

async fn sidebar(user: &User) -> laravel::Result<Value> {
    let projects = Project::query().order_by(Project::name.asc()).get().await?;
    let triage_counts = laravel::resolve::<TriageCounts>().await?;

    let mut chats = Vec::new();

    for chat in Session::query()
        .filter(Session::user_id.eq(user.id) & Session::kind.eq(kind::CHAT))
        .order_by(Session::updated_at.desc())
        .limit(30)
        .get()
        .await?
    {
        let project_name = projects
            .iter()
            .find(|project| Some(project.id) == chat.project_id)
            .map(|project| project.name.clone());

        chats.push(json!({ "id": chat.id, "title": chat.title, "state": chat.state, "project_name": project_name }));
    }

    let mut listed = Vec::new();

    for project in &projects {
        let mut project_efforts = Vec::new();

        for effort in Effort::query()
            .filter(Effort::of_user_in(user, project.id))
            .order_by(Effort::id.desc())
            .get()
            .await?
        {
            project_efforts.push(json!({
                "id": effort.id,
                "title": effort.title,
                "stage": effort.stage,
                "ended": effort.ended_at.is_some(),
                // Merged through a pull request, so the next Release would carry it.
                "unreleased": effort.stage == stage::DONE && effort.pr_number.is_some() && effort.release_id.is_none(),
                "needs_you": efforts::needs_you(&effort).await?,
            }));
        }

        listed.push(json!({
            "id": project.id,
            "name": project.name,
            "efforts": project_efforts,
            "needs_triage": triage_counts.get(project.id, user),
        }));
    }

    Ok(json!({ "chats": chats, "projects": listed, "needs_you": needs_you(user).await? }))
}

/// The User's own Sessions that wait on them, Waiting points and all, and their pending Drafts.
async fn needs_you(user: &User) -> laravel::Result<usize> {
    let waiting_sessions = Session::query()
        .filter(Session::user_id.eq(user.id) & Session::state.is_in([state::NEEDS_YOU, state::INTERRUPTED]))
        .count()
        .await?;
    let pending = Draft::query()
        .filter(Draft::status.eq(draft_status::PENDING))
        .get()
        .await?;
    let theirs: Vec<i64> = Session::query()
        .filter(Session::user_id.eq(user.id) & Session::id.is_in(pending.iter().map(|draft| draft.session_id)))
        .get()
        .await?
        .into_iter()
        .map(|session| session.id)
        .collect();
    let waiting_drafts = pending
        .iter()
        .filter(|draft| theirs.contains(&draft.session_id))
        .count();

    Ok(waiting_sessions as usize + waiting_drafts)
}
