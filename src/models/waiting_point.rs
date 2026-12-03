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
}

pub mod status {
    pub const PENDING: &str = "pending";
    pub const RESOLVED: &str = "resolved";
    pub const CANCELLED: &str = "cancelled";
}
