use laravel::inertia::{self, Page, props};
use laravel::model::update;
use laravel::prelude::*;
use serde_json::json;

use super::back;
use crate::models::session::state;
use crate::models::{Account, Session};
use crate::sessions::{Logins, SessionHub};

pub async fn index(hub: Inject<SessionHub>, logins: Inject<Logins>) -> laravel::Result<Page> {
    let mut accounts = Vec::new();

    for account in Account::query().order_by(Account::name.asc()).get().await? {
        let open_sessions = Session::query()
            .filter(Session::account_id.eq(account.id) & Session::state.ne(state::ENDED))
            .count()
            .await?;

        accounts.push(json!({
            "id": account.id,
            "name": account.name,
            "config_dir": account.config_dir,
            "current": account.current,
            "open_sessions": open_sessions,
            "usage": hub.usage(Some(account.id)),
            "login": logins.login(Some(account.id)),
        }));
    }

    Ok(inertia::render("Accounts/Index", props! { accounts }))
}

#[laravel::input]
#[validate(anyone)]
pub struct NewName {
    #[validate(required, max_length(255))]
    name: String,
}

pub async fn update(
    account: Account,
    hub: Inject<SessionHub>,
    Valid(input): Valid<NewName>,
) -> laravel::Result<Redirect> {
    let name = input.name.trim();

    if name.is_empty() {
        laravel::validation::invalid!(name => "Give the Account a name.");
    }

    let taken = Account::query()
        .filter(Account::name.eq(name) & Account::id.ne(account.id))
        .count()
        .await?;

    if taken > 0 {
        laravel::validation::invalid!(name => "Another Account already has this name.");
    }

    update!(Account::query().filter(Account::id.eq(account.id)) { name: name }).await?;
    hub.changed("accounts", account.id);

    Ok(Redirect::back())
}

/// Loom forgets the Account. Its config dir stays on disk, credentials and all.
pub async fn destroy(account: Account, hub: Inject<SessionHub>) -> laravel::Result<Redirect> {
    back(remove(account, &hub).await)
}

async fn remove(account: Account, hub: &SessionHub) -> laravel::Result<()> {
    let others = Account::query().filter(Account::id.ne(account.id)).count().await?;

    if account.current && others > 0 {
        laravel::abort!(409, "Switch to another Account before removing this one.");
    }

    let open = Session::query()
        .filter(Session::account_id.eq(account.id) & Session::state.ne(state::ENDED))
        .count()
        .await?;

    if open > 0 {
        laravel::abort!(409, "End this Account's Sessions before removing it.");
    }

    let id = account.id;
    account.delete().await?;
    hub.changed("accounts", id);

    Ok(())
}
