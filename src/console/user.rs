use laravel::console::{Console, command};
use laravel::model::{create, update};

use crate::console::theme;
use crate::models::User;

/// Add a User who signs in to this Served Loom, such as its first.
#[command("user:add")]
pub async fn add(
    /// What to call the User.
    name: String,
    /// The email address the User signs in with.
    email: String,
    /// The User's password. Leave it out to be asked for it, so it stays out of your shell's history.
    #[arg(long)]
    password: Option<String>,
    console: &mut Console,
) -> laravel::Result<u8> {
    theme::weave(console);
    let name = name.trim().to_owned();
    let email = email.trim().to_lowercase();

    if name.is_empty() || !email.contains('@') {
        console.error("A User needs a name and an email address.");
        return Ok(1);
    }

    if User::first_where(User::email.eq(&email)).await?.is_some() {
        console.error(format!("There is already a User with {email}."));
        return Ok(1);
    }

    let password = match password {
        Some(password) => password,
        None => console.password("Choose a password").required(true).await?,
    };

    create!(User {
        name: name.as_str(),
        email: email.as_str(),
        password: password.as_str(),
    })
    .await?;

    console.success(format!("Added {name}, who signs in as {email}."));

    Ok(0)
}

/// Set a new password for the User with this email address, and sign them out everywhere.
#[command("user:password")]
pub async fn password(
    /// The email address the User signs in with.
    email: String,
    /// The new password. Leave it out to be asked for it, so it stays out of your shell's history.
    #[arg(long)]
    password: Option<String>,
    console: &mut Console,
) -> laravel::Result<u8> {
    theme::weave(console);
    let email = email.trim().to_lowercase();

    let user = User::first_where(User::email.eq(&email))
        .await?
        .filter(|user| !user.implicit);
    let Some(user) = user else {
        console.error(format!("There is no User with {email}."));
        return Ok(1);
    };

    let password = match password {
        Some(password) => password,
        None => console.password("Choose a new password").required(true).await?,
    };

    // A new hash fails every signed-in session's fingerprint, which signs the User out there...
    update!(User::query().filter(User::id.eq(user.id)) { password: password.as_str() }).await?;

    console.success(format!("{} has a new password.", user.name));

    Ok(0)
}
