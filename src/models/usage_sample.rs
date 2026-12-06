use laravel::model::model;
use laravel::time::Timestamp;

/// How far a window of the Usage limit moved while Claude Code spent a known amount, which tells
/// Loom what a dollar of work uses of that window.
#[model]
pub struct UsageSample {
    pub id: i64,
    pub profile_id: Option<i64>,
    pub window: String,
    pub percent: f64,
    pub cost_usd: f64,
    pub created_at: Timestamp,
}
