use laravel::prelude::*;

use super::back;
use crate::factory::{efforts, maps, triage};
use crate::models::Draft;

#[laravel::input]
#[validate(anyone)]
pub struct Decision {
    #[validate(required)]
    decision: String,
    feedback: Option<String>,
}

/// Approves a Draft, of an Effort, a Map or a Triage, or sends it back with the user's comment.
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

    back(match (draft.map_id, draft.triage_id) {
        (Some(_), _) => maps::decide_draft(draft, approve, input.feedback).await,
        (None, Some(_)) => triage::decide_draft(draft, approve, input.feedback).await,
        (None, None) => efforts::decide_draft(draft, approve, input.feedback).await,
    })
}
