use laravel::model::{model, update};
use laravel::time::Timestamp;

/// A Claude login that Claude Code runs under: its whole config dir, credentials and all.
#[model]
pub struct Profile {
    pub id: i64,
    pub user_id: i64,
    pub name: String,
    pub config_dir: String,
    /// Whether new Sessions start under this Profile. At most one Profile is current.
    #[default]
    pub current: bool,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl Profile {
    /// The Profile new Sessions start under, if any Profile is registered.
    pub async fn find_current() -> laravel::Result<Option<Profile>> {
        Profile::first_where(Profile::current.eq(true)).await
    }

    /// The id of the Current Profile, if any Profile is registered.
    pub async fn current_id() -> laravel::Result<Option<i64>> {
        Ok(Self::find_current().await?.map(|profile| profile.id))
    }

    /// Makes this the Profile new Sessions start under, in Loom and in the terminal.
    pub async fn make_current(&self) -> laravel::Result<()> {
        let id = self.id;

        laravel::db::transaction(async |_| {
            update!(Profile::query().filter(Profile::id.ne(id)) { current: false }).await?;
            update!(Profile::query().filter(Profile::id.eq(id)) { current: true }).await?;
            Ok(())
        })
        .await
    }
}
