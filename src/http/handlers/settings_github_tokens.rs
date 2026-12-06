use laravel::auth::Authenticated;
use laravel::model::update;
use laravel::prelude::*;
use laravel::validation::{ValidatesRequest, invalid};

use super::settings::served_only;
use crate::factory::github;
use crate::models::User;

#[laravel::input]
pub struct GitHubToken {
    #[validate(required, max_length(255))]
    github_token: String,
}

impl ValidatesRequest for GitHubToken {
    async fn authorize(_: &Request) -> laravel::Result<bool> {
        served_only()?;

        Ok(true)
    }
}

/// Saves the token the signed-in User publishes to GitHub with, once GitHub says whose it is.
pub async fn update(
    Authenticated(user): Authenticated<User>,
    Valid(input): Valid<GitHubToken>,
) -> laravel::Result<Redirect> {
    let token = input.github_token.trim();

    let Some(login) = github::token_login(token).await? else {
        invalid!(github_token => "GitHub didn't accept this token. Check that it's whole and hasn't expired.");
    };

    update!(User::query().filter(User::id.eq(user.id)) {
        github_token: Some(token),
        github_login: Some(login),
    })
    .await?;

    Ok(Redirect::back())
}

pub async fn destroy(Authenticated(user): Authenticated<User>) -> laravel::Result<Redirect> {
    served_only()?;

    update!(User::query().filter(User::id.eq(user.id)) {
        github_token: None::<String>,
        github_login: None::<String>,
    })
    .await?;

    Ok(Redirect::back())
}
