use laravel::auth::Authenticated;
use laravel::model::update;
use laravel::prelude::*;

use crate::models::{Effort, EffortPolicy, User};
use crate::sessions::SessionHub;

/// Dismisses the error of the Effort's last step for good, without running anything again.
pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    effort: Effort,
    hub: Inject<SessionHub>,
) -> laravel::Result<Redirect> {
    user.authorize(EffortPolicy::drive, &effort).await?;
    update!(Effort::query().filter(Effort::id.eq(effort.id)) { error: None::<String> }).await?;
    hub.changed("efforts", effort.id, effort.user_id);
    hub.changed("projects", effort.project_id, None);

    Ok(Redirect::back())
}
