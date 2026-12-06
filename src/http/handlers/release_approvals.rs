use laravel::auth::Authenticated;
use laravel::prelude::*;

use super::back;
use crate::factory::releases;
use crate::models::{Release, ReleasePolicy, User};

/// Approves a Release's Draft: Loom makes the version commit, runs the Gates, and publishes it.
pub async fn store(Authenticated(user): Authenticated<User>, release: Release) -> laravel::Result<Redirect> {
    user.authorize(ReleasePolicy::drive, &release).await?;
    back(releases::approve(release).await)
}
