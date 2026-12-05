use laravel::model::model;
use laravel::time::Timestamp;

#[model]
pub struct GateRun {
    pub id: i64,
    pub effort_id: Option<i64>,
    pub release_id: Option<i64>,
    pub ticket_id: Option<i64>,
    pub map_id: Option<i64>,
    pub triage_id: Option<i64>,
    pub trigger: String,
    pub name: String,
    pub command: String,
    pub status: String,
    pub exit_code: Option<i64>,
    pub output: String,
    pub head_sha: Option<String>,
    pub finished_at: Option<Timestamp>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

pub mod status {
    pub const RUNNING: &str = "running";
    pub const PASSED: &str = "passed";
    pub const FAILED: &str = "failed";
    pub const ERRORED: &str = "errored";
}
