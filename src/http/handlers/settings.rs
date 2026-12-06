use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::model::update;
use laravel::prelude::*;
use serde_json::json;

use crate::models::User;

/// The signed-in User's own settings. Only a Served Loom has them: the implicit User has none.
pub async fn edit(Authenticated(user): Authenticated<User>) -> laravel::Result<Page> {
    Ok(inertia::render(
        "Settings/Edit",
        props! { settings => json!({
            "name": user.name,
            "email": user.email,
            "github_login": user.github_login,
        }) },
    ))
}

#[laravel::input]
#[validate(authenticated)]
pub struct Details {
    #[validate(required, max_length(255))]
    name: String,
    /// A removed User's email stays taken, so that they can always be restored.
    #[transform(lowercase)]
    #[validate(required, email, max_length(255), unique(User::email, ignore = user))]
    email: String,
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Valid(details): Valid<Details>,
) -> laravel::Result<Redirect> {
    let name = details.name.trim();

    if name.is_empty() {
        laravel::validation::invalid!(name => "Give yourself a name.");
    }

    update!(User::query().filter(User::id.eq(user.id)) {
        name: name,
        email: details.email.trim(),
    })
    .await?;

    Ok(Redirect::back())
}
