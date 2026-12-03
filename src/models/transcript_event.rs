use laravel::model::model;
use laravel::time::Timestamp;

#[model]
pub struct TranscriptEvent {
    pub id: i64,
    pub session_id: i64,
    pub seq: i64,
    pub kind: String,
    pub data: serde_json::Value,
    pub created_at: Timestamp,
}
