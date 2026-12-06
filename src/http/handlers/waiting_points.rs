use std::collections::HashMap;

use laravel::auth::Authenticated;
use laravel::prelude::*;
use serde_json::Value;

use super::back;
use crate::factory::efforts;
use crate::models::waiting_point::kind;
use crate::models::{Session, SessionPolicy, User, WaitingPoint};
use crate::sessions::{Answer, RoundAnswer, SessionHub};

#[laravel::input]
#[validate(anyone)]
pub struct Response {
    #[validate(required)]
    decision: String,
    message: Option<String>,
    answers: Option<Value>,
    round: Option<Value>,
    /// The 1-based position of the Deepening opportunity carried, for an Architecture scan.
    pick: Option<i64>,
}

/// Records the user's response to a Waiting point and passes it to Claude Code. Carrying one of an
/// Architecture scan's Deepening opportunities also retitles the Effort.
pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<i64>,
    hub: Inject<SessionHub>,
    Valid(input): Valid<Response>,
) -> laravel::Result<Redirect> {
    let waiting_point = WaitingPoint::find_or_fail(id).await?;
    let session = Session::find_or_fail(waiting_point.session_id).await?;
    user.authorize(SessionPolicy::drive, &session).await?;

    let answer = match input.decision.as_str() {
        "allow" => Answer::Allow,
        "allow_always" => Answer::AllowAlways,
        "deny" => Answer::Deny(input.message.filter(|message| !message.trim().is_empty())),
        "answer" => match (input.round, input.answers) {
            (Some(Value::Array(round)), _) => Answer::Round(
                round
                    .iter()
                    .map(|entry| RoundAnswer {
                        accepted: entry["accepted"].as_bool().unwrap_or(false),
                        answer: entry["answer"].as_str().unwrap_or_default().to_owned(),
                    })
                    .collect(),
            ),
            (_, Some(Value::Object(answers))) => Answer::Question(
                answers
                    .into_iter()
                    .map(|(question, answer)| {
                        let answer = match answer {
                            Value::String(answer) => answer,
                            Value::Array(labels) => {
                                labels.iter().filter_map(Value::as_str).collect::<Vec<_>>().join(", ")
                            }
                            other => other.to_string(),
                        };

                        (question, answer)
                    })
                    .collect::<HashMap<_, _>>(),
            ),
            _ => laravel::validation::invalid!(decision => "An answer needs its answers."),
        },
        "none" if waiting_point.kind == kind::SCAN => {
            Answer::NoneOfThese(input.message.unwrap_or_default().trim().to_owned())
        }
        "none" => {
            laravel::validation::invalid!(decision => "Only an Architecture scan can be answered with none of these.")
        }
        "pick" if waiting_point.kind == kind::SCAN => {
            let count = waiting_point.payload["opportunities"].as_array().map_or(0, Vec::len) as i64;
            let Some(position) = input.pick.filter(|pick| (1..=count).contains(pick)) else {
                laravel::validation::invalid!(pick => "Pick one of the report's Deepening opportunities.")
            };

            return back(efforts::carry(waiting_point, position as usize).await);
        }
        "pick" => {
            laravel::validation::invalid!(decision => "Only an Architecture scan can be answered with a pick.")
        }
        _ => laravel::validation::invalid!(decision => "Loom doesn't know this decision."),
    };

    back(hub.answer(waiting_point, answer).await)
}
