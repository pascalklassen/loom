use laravel::model::model;
use laravel::time::Timestamp;

#[model]
pub struct WaitingPoint {
    pub id: i64,
    pub session_id: i64,
    pub request_id: Option<String>,
    pub kind: String,
    pub status: String,
    pub payload: serde_json::Value,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

pub mod kind {
    pub const PERMISSION: &str = "permission";
    pub const QUESTION: &str = "question";
    pub const ROUND: &str = "round";
    /// An Architecture scan's report of Deepening opportunities, waiting for the user's pick.
    pub const SCAN: &str = "scan";

    /// Kinds Loom asks the user itself, not Claude Code mid-turn: they outlive the Session's
    /// process, and only go when the Session itself is over.
    pub fn outlives_its_turn(kind: &str) -> bool {
        kind == ROUND || kind == SCAN
    }
}

pub mod status {
    pub const PENDING: &str = "pending";
    pub const RESOLVED: &str = "resolved";
    pub const CANCELLED: &str = "cancelled";
}
