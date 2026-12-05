use laravel::model::update;
use laravel::prelude::*;

use crate::models::Effort;
use crate::sessions::SessionHub;

/// Dismisses the error of the Effort's last step for good, without running anything again.
pub async fn destroy(effort: Effort, hub: Inject<SessionHub>) -> laravel::Result<Redirect> {
    update!(Effort::query().filter(Effort::id.eq(effort.id)) { error: None::<String> }).await?;
    hub.changed("efforts", effort.id);
    hub.changed("projects", effort.project_id);

    Ok(Redirect::back())
}
