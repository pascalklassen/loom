use laravel::auth::Authenticated;
use laravel::prelude::*;

use super::back;
use crate::factory::releases;
use crate::models::{Release, ReleasePolicy, User};

/// Runs a failed Release again.
pub async fn store(Authenticated(user): Authenticated<User>, release: Release) -> laravel::Result<Redirect> {
    user.authorize(ReleasePolicy::drive, &release).await?;
    back(releases::retry(release).await)
}
