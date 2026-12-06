use laravel::auth::{Authenticatable, RememberToken};
use laravel::crypt::Encrypted;
use laravel::hash::PasswordHash;
use laravel::model::{Faker, IntoCreate, create, factory, model};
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
