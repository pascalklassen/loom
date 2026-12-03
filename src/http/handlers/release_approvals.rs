use laravel::prelude::*;

use super::back;
use crate::factory::releases;
use crate::models::Release;

/// Approves a Release's Draft: Loom makes the version commit, runs the Gates, and publishes it.
pub async fn store(release: Release) -> laravel::Result<Redirect> {
    back(releases::approve(release).await)
}
