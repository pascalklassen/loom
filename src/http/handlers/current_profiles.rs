use laravel::auth::Authenticated;
use laravel::prelude::*;

use crate::models::{Profile, ProfilePolicy, User};
use crate::sessions::SessionHub;

#[laravel::input]
#[validate(anyone)]
pub struct NewCurrentProfile {
    #[validate(required)]
    profile_id: i64,
}

/// Switches the Profile the User's new Sessions start under. Sessions already started keep theirs.
pub async fn update(
    Authenticated(user): Authenticated<User>,
    hub: Inject<SessionHub>,
    Valid(input): Valid<NewCurrentProfile>,
) -> laravel::Result<Redirect> {
    let profile = Profile::find_or_fail(input.profile_id).await?;
    user.authorize(ProfilePolicy::manage, &profile).await?;

    profile.make_current().await?;
    hub.changed("profiles", profile.id, profile.user_id);

    Ok(Redirect::back())
}
