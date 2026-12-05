use laravel::model::model;
use laravel::time::Timestamp;

#[model]
pub struct Draft {
    pub id: i64,
    pub effort_id: Option<i64>,
    pub map_id: Option<i64>,
    pub triage_id: Option<i64>,
    pub session_id: i64,
    pub kind: String,
    pub status: String,
    pub payload: serde_json::Value,
    pub feedback: Option<String>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

pub mod kind {
    pub const SPEC: &str = "spec";
    pub const TICKETS: &str = "tickets";
    pub const MAP: &str = "map";
    /// The Efforts a Map hands off.
    pub const EFFORTS: &str = "efforts";
    /// The outcome of a Triage.
    pub const TRIAGE: &str = "triage";
    /// Issues an agent found, which Loom files once the user ticks them.
    pub const PROPOSED_ISSUES: &str = "proposed_issues";
}

pub mod status {
    pub const PENDING: &str = "pending";
    pub const APPROVED: &str = "approved";
    pub const CHANGES_REQUESTED: &str = "changes_requested";
    pub const SUPERSEDED: &str = "superseded";
}
