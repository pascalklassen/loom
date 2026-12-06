use laravel::auth::Authenticated;
use laravel::prelude::*;

use super::back;
use crate::models::{Profile, ProfilePolicy, User};
use crate::sessions::{Logins, SessionHub};

/// Logs Claude Code in under the Profile. Claude Code opens the browser, and pages hear how it goes.
pub async fn store(
    Authenticated(user): Authenticated<User>,
    profile: Profile,
    logins: Inject<Logins>,
    hub: Inject<SessionHub>,
) -> laravel::Result<Redirect> {
    user.authorize(ProfilePolicy::manage, &profile).await?;
    let started = logins.log_in(&profile);
    hub.changed("profiles", profile.id, profile.user_id);

    back(started)
}

#[laravel::input]
#[validate(anyone)]
pub struct PastedCode {
    #[validate(required, max_length(2000))]
    code: String,
}

/// Hands Claude Code the code the login page showed, for when the browser can't reach it.
pub async fn update(
    Authenticated(user): Authenticated<User>,
    profile: Profile,
    logins: Inject<Logins>,
    Valid(input): Valid<PastedCode>,
) -> laravel::Result<Redirect> {
    user.authorize(ProfilePolicy::manage, &profile).await?;
    back(paste(&profile, &logins, &input.code))
}

fn paste(profile: &Profile, logins: &Logins, code: &str) -> laravel::Result<()> {
    if !logins.paste(Some(profile.id), code) {
        laravel::abort!(409, "Claude Code is no longer waiting for a code. Log in again.");
    }

    Ok(())
}

/// Stops a login under way, or lets go of why the last one failed.
pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    profile: Profile,
    logins: Inject<Logins>,
    hub: Inject<SessionHub>,
) -> laravel::Result<Redirect> {
    user.authorize(ProfilePolicy::manage, &profile).await?;
    logins.cancel(Some(profile.id));
    hub.changed("profiles", profile.id, profile.user_id);

    Ok(Redirect::back())
}
