use laravel::prelude::*;

use crate::models::Account;
use crate::sessions::SessionHub;

#[laravel::input]
#[validate(anyone)]
pub struct NewCurrentAccount {
    #[validate(required)]
    account_id: i64,
}

/// Switches the Account new Sessions start under. Sessions already started keep theirs.
pub async fn update(hub: Inject<SessionHub>, Valid(input): Valid<NewCurrentAccount>) -> laravel::Result<Redirect> {
    let account = Account::find_or_fail(input.account_id).await?;

    account.make_current().await?;
    hub.changed("accounts", account.id);

    Ok(Redirect::back())
}
