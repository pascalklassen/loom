//! Usage estimates: Loom's guess at how much of the Usage limit a Ticket will use, from what
//! finished Tickets of its size cost and how much of the window a dollar of work has used.

use serde::Serialize;
use serde_json::{Value, json};

use crate::models::ticket::state as ticket_state;
use crate::models::{Profile, Ticket, TranscriptEvent, UsageSample};
use crate::sessions::SessionHub;

/// How many finished Tickets of a size the guess looks back on.
const LOOK_BACK: usize = 10;

/// How many samples of the Usage limit's movement the rate is drawn from.
const SAMPLES: u64 = 20;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Estimate {
    /// The window the range is a share of: `five_hour`, or `seven_day` for a profile without one.
    pub window: String,
    pub low: f64,
    pub high: f64,
}

/// What a dollar of Claude Code's work has used of a window, in percent.
#[derive(Debug, Clone, PartialEq)]
pub struct Rate {
    pub window: String,
    pub percent_per_dollar: f64,
}

/// Guesses a Ticket's share of the window from the costs of finished Tickets, newest first, as
/// `(size, cost in dollars)`. Without a finished Ticket of its size, or a known rate, there is no guess.
pub fn estimate(size: &str, finished: &[(String, f64)], rate: Option<&Rate>) -> Option<Estimate> {
    let rate = rate?;
    let costs: Vec<f64> = finished
        .iter()
        .filter(|(finished_size, _)| finished_size == size)
        .map(|(_, cost)| *cost)
        .take(LOOK_BACK)
        .collect();

    let low = costs.iter().copied().reduce(f64::min)?;
    let high = costs.iter().copied().reduce(f64::max)?;
    let share = |cost: f64| (cost * rate.percent_per_dollar * 10.0).round() / 10.0;

    Some(Estimate {
        window: rate.window.clone(),
        low: share(low),
        high: share(high),
    })
}

/// What a Session has spent. Claude Code reports a running total at the end of each turn.
pub async fn session_cost(session_id: i64) -> laravel::Result<Option<f64>> {
    let results = TranscriptEvent::query()
        .filter(TranscriptEvent::session_id.eq(session_id) & TranscriptEvent::kind.eq("result"))
        .get()
        .await?;

    Ok(results
        .iter()
        .filter_map(|result| result.data["cost_usd"].as_f64())
        .reduce(f64::max))
}

/// The Tickets as the Effort's page shows them, each with its Usage estimate.
pub async fn shown(user_id: i64, tickets: Vec<Ticket>, hub: &SessionHub) -> laravel::Result<Vec<Value>> {
    let profile_id = Profile::current_id(user_id).await?;
    let rate = rate(profile_id, hub.estimated_window(profile_id)).await?;

    let finished: Vec<(String, f64)> = Ticket::query()
        .filter(Ticket::state.eq(ticket_state::DONE) & Ticket::cost_usd.is_not_null() & Ticket::size.is_not_null())
        .order_by(Ticket::updated_at.desc())
        .limit(200)
        .get()
        .await?
        .into_iter()
        .filter_map(|ticket| Some((ticket.size?, ticket.cost_usd?)))
        .collect();

    Ok(tickets
        .into_iter()
        .map(|ticket| {
            let estimate = ticket
                .size
                .as_deref()
                .and_then(|size| estimate(size, &finished, rate.as_ref()));
            let mut shown = json!(ticket);
            shown["estimate"] = json!(estimate);

            shown
        })
        .collect())
}

/// What a dollar of work uses of the window, learned only from the Profile's own samples, since
/// each plan's window is a different size.
async fn rate(profile_id: Option<i64>, window: &str) -> laravel::Result<Option<Rate>> {
    let profile = match profile_id {
        Some(profile_id) => UsageSample::profile_id.eq(profile_id),
        None => UsageSample::profile_id.is_null(),
    };
    let samples = UsageSample::query()
        .filter(UsageSample::window.eq(window) & profile)
        .order_by(UsageSample::id.desc())
        .limit(SAMPLES)
        .get()
        .await?;

    let percent: f64 = samples.iter().map(|sample| sample.percent).sum();
    let cost: f64 = samples.iter().map(|sample| sample.cost_usd).sum();

    Ok((cost > 0.0).then(|| Rate {
        window: window.to_owned(),
        percent_per_dollar: percent / cost,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn finished() -> Vec<(String, f64)> {
        [("M", 2.0), ("S", 0.5), ("M", 4.0), ("M", 3.0)]
            .map(|(size, cost)| (size.to_owned(), cost))
            .into()
    }

    #[test]
    fn a_tickets_range_runs_from_the_cheapest_to_the_dearest_finished_ticket_of_its_size() {
        let rate = Rate {
            window: "five_hour".into(),
            percent_per_dollar: 2.5,
        };

        assert_eq!(
            estimate("M", &finished(), Some(&rate)),
            Some(Estimate {
                window: "five_hour".into(),
                low: 5.0,
                high: 10.0
            })
        );
    }

    #[test]
    fn only_the_latest_finished_tickets_of_a_size_count() {
        let rate = Rate {
            window: "seven_day".into(),
            percent_per_dollar: 1.0,
        };
        let mut finished: Vec<(String, f64)> = vec![("L".to_owned(), 1.0); LOOK_BACK];
        finished.push(("L".to_owned(), 50.0));

        assert_eq!(
            estimate("L", &finished, Some(&rate)).map(|estimate| estimate.high),
            Some(1.0)
        );
    }

    #[test]
    fn there_is_no_guess_without_history_or_a_rate() {
        let rate = Rate {
            window: "five_hour".into(),
            percent_per_dollar: 2.5,
        };

        assert_eq!(estimate("L", &finished(), Some(&rate)), None);
        assert_eq!(estimate("M", &finished(), None), None);
    }
}
