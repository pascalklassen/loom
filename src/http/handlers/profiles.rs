use laravel::inertia::{self, Page, props};
use laravel::model::update;
use laravel::prelude::*;
use serde_json::json;

use super::back;
use crate::models::session::state;
use crate::models::{Profile, Session};
use crate::sessions::{Logins, SessionHub};

pub async fn index(hub: Inject<SessionHub>, logins: Inject<Logins>) -> laravel::Result<Page> {
    let mut profiles = Vec::new();

    for profile in Profile::query().order_by(Profile::name.asc()).get().await? {
        let open_sessions = Session::query()
            .filter(Session::profile_id.eq(profile.id) & Session::state.ne(state::ENDED))
            .count()
            .await?;

        profiles.push(json!({
            "id": profile.id,
            "name": profile.name,
            "config_dir": profile.config_dir,
            "current": profile.current,
            "open_sessions": open_sessions,
            "usage": hub.usage(Some(profile.id)),
            "login": logins.login(Some(profile.id)),
        }));
    }

    Ok(inertia::render("Profiles/Index", props! { profiles }))
}

#[laravel::input]
#[validate(anyone)]
pub struct NewName {
    #[validate(required, max_length(255))]
    name: String,
}

pub async fn update(
    profile: Profile,
    hub: Inject<SessionHub>,
    Valid(input): Valid<NewName>,
) -> laravel::Result<Redirect> {
    let name = input.name.trim();

    if name.is_empty() {
        laravel::validation::invalid!(name => "Give the Profile a name.");
    }

    let taken = Profile::query()
        .filter(Profile::name.eq(name) & Profile::id.ne(profile.id))
        .count()
        .await?;

    if taken > 0 {
        laravel::validation::invalid!(name => "Another Profile already has this name.");
    }

    update!(Profile::query().filter(Profile::id.eq(profile.id)) { name: name }).await?;
    hub.changed("profiles", profile.id);

    Ok(Redirect::back())
}

/// Loom forgets the Profile. Its config dir stays on disk, credentials and all.
pub async fn destroy(profile: Profile, hub: Inject<SessionHub>) -> laravel::Result<Redirect> {
    back(remove(profile, &hub).await)
}

async fn remove(profile: Profile, hub: &SessionHub) -> laravel::Result<()> {
    let others = Profile::query().filter(Profile::id.ne(profile.id)).count().await?;

    if profile.current && others > 0 {
        laravel::abort!(409, "Switch to another Profile before removing this one.");
    }

    let open = Session::query()
        .filter(Session::profile_id.eq(profile.id) & Session::state.ne(state::ENDED))
        .count()
        .await?;

    if open > 0 {
        laravel::abort!(409, "End this Profile's Sessions before removing it.");
    }

    let id = profile.id;
    profile.delete().await?;
    hub.changed("profiles", id);

    Ok(())
}
