use laravel::auth::{Access, policy};
use laravel::model::{model, update};
use laravel::time::Timestamp;

use crate::models::User;

/// A Claude login that Claude Code runs under: its whole config dir, credentials and all. It is one
/// User's own.
#[model]
pub struct Profile {
    pub id: i64,
    pub user_id: i64,
    pub name: String,
    pub config_dir: String,
    /// Whether the User's new Sessions start under this Profile. At most one of a User's Profiles is
    /// current.
    #[default]
    pub current: bool,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl Profile {
    /// The User's Profiles, by name.
    pub async fn of(user_id: i64) -> laravel::Result<Vec<Profile>> {
        Profile::query()
            .filter(Profile::user_id.eq(user_id))
            .order_by(Profile::name.asc())
            .get()
            .await
    }

    /// The User's Profile of this name, if they have one.
    pub async fn named(user_id: i64, name: &str) -> laravel::Result<Option<Profile>> {
        Profile::first_where(Profile::user_id.eq(user_id) & Profile::name.eq(name)).await
    }

    /// The Profile the User's new Sessions start under, if they have registered any.
    pub async fn find_current(user_id: i64) -> laravel::Result<Option<Profile>> {
        Profile::first_where(Profile::user_id.eq(user_id) & Profile::current.eq(true)).await
    }

    /// The id of the User's Current Profile, if they have registered any.
    pub async fn current_id(user_id: i64) -> laravel::Result<Option<i64>> {
        Ok(Self::find_current(user_id).await?.map(|profile| profile.id))
    }

    /// Makes this the Profile its User's new Sessions start under, in Loom and in the terminal.
    pub async fn make_current(&self) -> laravel::Result<()> {
        let (id, user_id) = (self.id, self.user_id);

        laravel::db::transaction(async |_| {
            update!(Profile::query().filter(Profile::user_id.eq(user_id) & Profile::id.ne(id)) { current: false })
                .await?;
            update!(Profile::query().filter(Profile::id.eq(id)) { current: true }).await?;
            Ok(())
        })
        .await
    }
}

pub struct ProfilePolicy;

#[policy]
impl ProfilePolicy {
    /// Only a Profile's User sees it or uses it. Anyone else is told it doesn't exist.
    pub fn manage(user: &User, profile: &Profile) -> Access {
        if user.id == profile.user_id {
            Access::allow()
        } else {
            Access::deny_as_not_found()
        }
    }
}
