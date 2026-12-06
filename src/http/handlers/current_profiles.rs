use laravel::prelude::*;

use crate::models::Profile;
use crate::sessions::SessionHub;

#[laravel::input]
#[validate(anyone)]
pub struct NewCurrentProfile {
    #[validate(required)]
    profile_id: i64,
}

/// Switches the Profile new Sessions start under. Sessions already started keep theirs.
pub async fn update(hub: Inject<SessionHub>, Valid(input): Valid<NewCurrentProfile>) -> laravel::Result<Redirect> {
    let profile = Profile::find_or_fail(input.profile_id).await?;

    profile.make_current().await?;
    hub.changed("profiles", profile.id);

    Ok(Redirect::back())
}
