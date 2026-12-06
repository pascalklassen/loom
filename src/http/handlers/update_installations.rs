use laravel::prelude::*;

use crate::config::loom::Loom;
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
    refuse_when_served()?;
    updates.install(input.now).await?;

    Ok(Redirect::back())
}

/// Keeps working instead of waiting for the Update to install.
pub async fn destroy(updates: Inject<Updates>) -> laravel::Result<Redirect> {
    refuse_when_served()?;
    updates.put_off().await;

    Ok(Redirect::back())
}

/// A Served Loom moves to a newer Version with a newer image, never by an Update.
fn refuse_when_served() -> laravel::Result<()> {
    if laravel::config().section::<Loom>().served {
        laravel::abort!(404, "A Served Loom has no Updates.");
    }

    Ok(())
}
