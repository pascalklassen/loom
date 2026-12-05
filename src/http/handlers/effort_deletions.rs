use laravel::prelude::*;

use crate::factory::efforts;
use crate::models::Effort;

/// Deletes the Effort: Ends it if it isn't over yet, then forgets it for good.
pub async fn store(effort: Effort, request: Request) -> laravel::Result<Redirect> {
    if let Err(error) = efforts::delete(effort.id).await {
        return super::back(Err(error));
    }

    Ok(super::away_from(
        &request,
        &format!("/efforts/{}", effort.id),
        format!("/projects/{}", effort.project_id),
    ))
}
