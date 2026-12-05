use laravel::prelude::*;

use super::back;
use crate::models::Account;
use crate::sessions::{Logins, SessionHub};

/// Logs Claude Code in under the Account. Claude Code opens the browser, and pages hear how it goes.
pub async fn store(account: Account, logins: Inject<Logins>, hub: Inject<SessionHub>) -> laravel::Result<Redirect> {
    let started = logins.log_in(&account);
    hub.changed("accounts", account.id);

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
    account: Account,
    logins: Inject<Logins>,
    Valid(input): Valid<PastedCode>,
) -> laravel::Result<Redirect> {
    back(paste(&account, &logins, &input.code))
}

fn paste(account: &Account, logins: &Logins, code: &str) -> laravel::Result<()> {
    if !logins.paste(Some(account.id), code) {
        laravel::abort!(409, "Claude Code is no longer waiting for a code. Log in again.");
    }

    Ok(())
}

/// Stops a login under way, or lets go of why the last one failed.
pub async fn destroy(account: Account, logins: Inject<Logins>, hub: Inject<SessionHub>) -> laravel::Result<Redirect> {
    logins.cancel(Some(account.id));
    hub.changed("accounts", account.id);

    Ok(Redirect::back())
}
