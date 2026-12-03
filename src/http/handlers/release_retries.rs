use laravel::prelude::*;

use super::back;
use crate::factory::releases;
use crate::models::Release;

/// Runs a failed Release again.
pub async fn store(release: Release) -> laravel::Result<Redirect> {
    back(releases::retry(release).await)
}
