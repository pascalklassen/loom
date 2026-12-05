use laravel::prelude::*;
use serde_json::{Value, json};

use crate::factory::commits;
use crate::models::Session;

#[laravel::input]
#[validate(anyone)]
pub struct Drafting {
    #[validate(required)]
    paths: Vec<String>,
}

/// Drafts a message for committing the ticked files, for the user to edit and approve.
pub async fn store(session: Session, Valid(input): Valid<Drafting>) -> laravel::Result<Json<Value>> {
    Ok(Json(
        json!({ "message": commits::draft(&session, &input.paths).await? }),
    ))
}
