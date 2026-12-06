use laravel::model::model;
use laravel::time::Timestamp;

/// A Retro: a Session of its own that looks back over a Chat's or an Effort's evidence and proposes
/// Issues about what made the work harder than it should have been. It started when it was created.
#[model]
pub struct Retro {
    pub id: i64,
    pub user_id: i64,
    /// The Effort it looks back on.
    pub effort_id: Option<i64>,
    /// The Chat Session it looks back on.
    pub chat_session_id: Option<i64>,
    pub session_id: i64,
    /// The file in Loom's home its evidence was written to. None for a Retro from before Loom kept it.
    pub evidence_path: Option<String>,
    /// How many Issues Loom filed from it.
    #[default]
    pub filed: i64,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
