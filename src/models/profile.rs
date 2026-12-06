use std::path::Path;

use laravel::auth::{Access, policy};
use laravel::model::{create, model, update};
use laravel::time::Timestamp;

use crate::models::User;
use crate::models::user::only_their_own;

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

    /// Adds a Profile of the User's in a new config dir of its own under `profiles`, for Claude Code
    /// to log in to. A User's first Profile is their Current Profile.
    pub async fn add(user_id: i64, name: &str, profiles: &Path) -> laravel::Result<Profile> {
        let first = Profile::query().filter(Profile::user_id.eq(user_id)).count().await? == 0;

        // The folder is named after the id, so renaming the Profile never moves it. Without its
        // folder the Profile is never registered...
        let id = laravel::db::transaction(async |_| {
            let profile = create!(Profile {
                user_id: user_id,
                name: name,
                config_dir: laravel::str::uuid().to_string(),
                current: first,
            })
            .await?;
            let dir = std::path::absolute(profiles.join(profile.id.to_string()))?;
            std::fs::create_dir_all(&dir)?;
            update!(Profile::query().filter(Profile::id.eq(profile.id)) { config_dir: dir.display().to_string() })
                .await?;

            Ok(profile.id)
        })
        .await?;

        Profile::find_or_fail(id).await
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
        only_their_own(user, profile.user_id)
    }
}
