use laravel::prelude::*;

use super::back;
use crate::defender::Defender;

/// Excludes the Worktrees of the Projects Loom hasn't yet asked about from Defender's scans, once
/// the user lets Windows run it as an administrator.
pub async fn store(defender: Inject<Defender>) -> laravel::Result<Redirect> {
    back(defender.exclude().await)
}

/// Leaves Defender scanning the Projects Loom hasn't yet asked about, and doesn't ask again.
pub async fn destroy(defender: Inject<Defender>) -> laravel::Result<Redirect> {
    back(defender.decline().await)
}
