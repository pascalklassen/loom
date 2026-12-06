use laravel::auth::Authenticated;
use laravel::prelude::*;

use super::back;
use crate::factory::{efforts, maps, retros, triage};
use crate::models::draft::kind;
use crate::models::{Draft, Session, SessionPolicy, User};

#[laravel::input]
#[validate(anyone)]
pub struct Decision {
    #[validate(required)]
    decision: String,
    feedback: Option<String>,
    /// The 1-based positions of the proposed Issues to file, when approving them.
    ticked: Option<Vec<i64>>,
}

/// Approves a Draft, of an Effort, a Map, a Triage or proposed Issues, or sends it back with the
/// user's comment. Each Draft's Session is its work's, so only that work's User decides it.
pub async fn update(
    Authenticated(user): Authenticated<User>,
    draft: Draft,
    Valid(input): Valid<Decision>,
) -> laravel::Result<Redirect> {
    user.authorize(SessionPolicy::drive, &Session::find_or_fail(draft.session_id).await?)
        .await?;
    let approve = input.decision == "approve";

    if !approve
        && input
            .feedback
            .as_deref()
            .is_none_or(|feedback| feedback.trim().is_empty())
    {
        laravel::validation::invalid!(feedback => "Say what should change.");
    }

    if draft.kind == kind::PROPOSED_ISSUES {
        if !approve && !retros::reworkable(&draft).await? {
            laravel::validation::invalid!(decision => retros::NOT_REWORKABLE);
        }

        let ticked = input.ticked.unwrap_or_default();

        return back(retros::decide_draft(draft, approve, input.feedback, &ticked).await);
    }

    back(match (draft.map_id, draft.triage_id) {
        (Some(_), _) => maps::decide_draft(draft, approve, input.feedback).await,
        (None, Some(_)) => triage::decide_draft(draft, approve, input.feedback).await,
        (None, None) => efforts::decide_draft(draft, approve, input.feedback).await,
    })
}
