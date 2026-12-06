use laravel::auth::{Access, Authenticatable, RememberToken, policy};
use laravel::crypt::Encrypted;
use laravel::db::{self, col};
use laravel::hash::PasswordHash;
use laravel::model::{Faker, IntoCreate, create, factory, model, update};
use laravel::time::Timestamp;

/// Someone who signs in to a Served Loom. A Desktop Loom has only the implicit User, which every
/// request acts as and which never signs in.
#[model]
#[derive(Authenticatable)]
pub struct User {
    pub id: i64,
    pub name: String,
    pub email: String,
    #[serde(skip)]
    pub password: Option<PasswordHash>,
    #[serde(skip)]
    pub remember_token: Option<RememberToken>,
    /// What the User publishes to GitHub with.
    #[serde(skip)]
    pub github_token: Option<Encrypted<String>>,
    pub github_login: Option<String>,
    pub removed_at: Option<Timestamp>,
    #[default]
    pub implicit: bool,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl User {
    /// The User a Desktop Loom acts as, which the migration that added Users made.
    pub async fn find_implicit() -> laravel::Result<User> {
        User::first_where(User::implicit.eq(true))
            .await?
            .ok_or_else(|| laravel::Error::msg("the implicit User is missing"))
    }

    /// Whether the User may sign in: neither removed nor the implicit User.
    pub fn can_sign_in(&self) -> bool {
        self.removed_at.is_none() && !self.implicit
    }

    /// Takes the User's sign-in away, wherever they are signed in. Nothing else of theirs changes.
    pub async fn remove(&self) -> laravel::Result<()> {
        update!(User::query().filter(User::id.eq(self.id)) {
            removed_at: Some(Timestamp::now()),
            remember_token: None::<RememberToken>,
        })
        .await?;

        db::table(laravel::config().session.table.as_str())
            .filter(col("user_id").eq(self.id))
            .delete()
            .await?;

        Ok(())
    }

    /// Lets a removed User sign in again.
    pub async fn restore(&self) -> laravel::Result<()> {
        update!(User::query().filter(User::id.eq(self.id)) { removed_at: None::<Timestamp> }).await?;

        Ok(())
    }

    /// The ids of the Users who haven't been removed, whose work still holds a Project.
    pub async fn ids_not_removed() -> laravel::Result<Vec<i64>> {
        Ok(User::query()
            .filter(User::removed_at.is_null())
            .get()
            .await?
            .into_iter()
            .map(|user| user.id)
            .collect())
    }
}

pub struct UserPolicy;

#[policy]
impl UserPolicy {
    /// The Users page manages the other Users. The implicit User isn't one, and a User's own
    /// details are their settings.
    pub fn manage(me: &User, user: &User) -> Access {
        if user.implicit || user.id == me.id {
            Access::deny_as_not_found()
        } else {
            Access::allow()
        }
    }
}

/// Private work is its User's alone: anyone else is told it doesn't exist.
pub fn only_their_own(user: &User, owner_id: i64) -> Access {
    if user.id == owner_id {
        Access::allow()
    } else {
        Access::deny_as_not_found()
    }
}

#[factory(User)]
pub struct UserFactory;

impl UserFactory {
    fn definition(fake: &mut Faker) -> impl IntoCreate<User> {
        create!(User {
            name: fake.name(),
            email: fake.unique().email(),
            password: "password",
        })
    }

    pub fn removed(self) -> Self {
        self.state(|user, _| user.removed_at(Timestamp::now()))
    }
}
