use laravel::prelude::*;

use super::back;
use crate::factory::efforts;
use crate::models::Draft;

#[laravel::input]
#[validate(anyone)]
pub struct Decision {
    #[validate(required)]
    decision: String,
    feedback: Option<String>,
}

/// Approves a Draft or sends it back with the user's comment.
pub async fn update(draft: Draft, Valid(input): Valid<Decision>) -> laravel::Result<Redirect> {
    let approve = input.decision == "approve";

    if !approve
        && input
            .feedback
            .as_deref()
            .is_none_or(|feedback| feedback.trim().is_empty())
    {
        laravel::validation::invalid!(feedback => "Say what should change.");
    }

    back(efforts::decide_draft(draft, approve, input.feedback).await)
}
