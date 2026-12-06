use laravel::auth::Authenticated;
use laravel::hash::Password;
use laravel::inertia::{self, Page, props};
use laravel::model::create;
use laravel::prelude::*;
use serde_json::json;

use crate::models::{User, UserPolicy};
use crate::sessions::SessionHub;

/// The Users the signed-in User may manage: everyone but themselves and the implicit User, the removed
/// ones too, so they can be restored.
pub async fn index(me: Authenticated<User>) -> laravel::Result<Page> {
    let users: Vec<_> = User::query()
        .filter(User::implicit.eq(false) & User::id.ne(me.id))
        .order_by(User::name.asc())
        .get()
        .await?
        .into_iter()
        .map(|user| {
            json!({
                "id": user.id,
                "name": user.name,
                "email": user.email,
                "removed": user.removed_at.is_some(),
            })
        })
        .collect();

    Ok(inertia::render("Users/Index", props! { users }))
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewUser {
    #[validate(required, max_length(255))]
    name: String,
    /// A removed User's email stays taken, so they can always be restored.
    #[transform(lowercase)]
    #[validate(required, email, max_length(255), unique(User::email))]
    email: String,
    #[validate(required, password)]
    password: Password,
}

/// Adds a User, who signs in with the email and starting password they were given.
pub async fn store(Valid(input): Valid<NewUser>) -> laravel::Result<Redirect> {
    let name = input.name.trim();

    if name.is_empty() {
        laravel::validation::invalid!(name => "Give the User a name.");
    }

    create!(User {
        name: name,
        email: input.email.trim(),
        password: input.password,
    })
    .await?;

    Ok(Redirect::back())
}

/// Removes a User: they can no longer sign in, wherever they were signed in, and their running
/// Claude Code processes stop. Their work stays as it is, for when they are restored.
pub async fn destroy(me: Authenticated<User>, user: User, hub: Inject<SessionHub>) -> laravel::Result<Redirect> {
    me.authorize(UserPolicy::manage, &user).await?;

    user.remove().await?;
    hub.changed("users", user.id, user.id);
    hub.stop_processes_of(user.id).await?;

    Ok(Redirect::back())
}
