use laravel::model::model;
use laravel::time::Timestamp;

#[model]
pub struct Project {
    pub id: i64,
    pub name: String,
    pub path: String,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
