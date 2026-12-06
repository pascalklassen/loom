use laravel::auth::Authenticated;
use laravel::model::update;
use laravel::prelude::*;

use crate::models::{Map, MapPolicy, User};
use crate::sessions::SessionHub;

/// Dismisses the error of the Map's last step for good, without running anything again.
pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    map: Map,
    hub: Inject<SessionHub>,
) -> laravel::Result<Redirect> {
    user.authorize(MapPolicy::drive, &map).await?;
    update!(Map::query().filter(Map::id.eq(map.id)) { error: None::<String> }).await?;
    hub.changed("maps", map.id, map.user_id);

    Ok(Redirect::back())
}
