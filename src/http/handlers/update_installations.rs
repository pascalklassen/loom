use laravel::prelude::*;

use crate::updates::Updates;

#[laravel::input]
#[validate(anyone)]
pub struct NewInstallation {
    /// Install even though Sessions are Working, which cuts them off.
    #[validate(required)]
    now: bool,
}

/// Installs the offered Update, now or once nothing is under way.
pub async fn store(updates: Inject<Updates>, Valid(input): Valid<NewInstallation>) -> laravel::Result<Redirect> {
    updates.install(input.now).await?;

    Ok(Redirect::back())
}

/// Keeps working instead of waiting for the Update to install.
pub async fn destroy(updates: Inject<Updates>) -> laravel::Result<Redirect> {
    updates.put_off().await;

    Ok(Redirect::back())
}
