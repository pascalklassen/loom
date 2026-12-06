use laravel::prelude::*;

use super::back;
use crate::models::Profile;
use crate::sessions::{Logins, SessionHub};

/// Logs Claude Code in under the Profile. Claude Code opens the browser, and pages hear how it goes.
pub async fn store(profile: Profile, logins: Inject<Logins>, hub: Inject<SessionHub>) -> laravel::Result<Redirect> {
    let started = logins.log_in(&profile);
    hub.changed("profiles", profile.id);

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
    profile: Profile,
    logins: Inject<Logins>,
    Valid(input): Valid<PastedCode>,
) -> laravel::Result<Redirect> {
    back(paste(&profile, &logins, &input.code))
}

fn paste(profile: &Profile, logins: &Logins, code: &str) -> laravel::Result<()> {
    if !logins.paste(Some(profile.id), code) {
        laravel::abort!(409, "Claude Code is no longer waiting for a code. Log in again.");
    }

    Ok(())
}

/// Stops a login under way, or lets go of why the last one failed.
pub async fn destroy(profile: Profile, logins: Inject<Logins>, hub: Inject<SessionHub>) -> laravel::Result<Redirect> {
    logins.cancel(Some(profile.id));
    hub.changed("profiles", profile.id);

    Ok(Redirect::back())
}
