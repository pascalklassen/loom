use laravel::auth::Auth;
use laravel::hash::Password;
use laravel::inertia::{self, Inertia, props};
use laravel::prelude::*;
use laravel::rate_limit::{self, Limit};
use laravel::validation::{ValidRequest, invalid};

use crate::config::loom::Loom;
use crate::http::handlers::home;
use crate::models::User;

#[laravel::input]
#[validate(anyone)]
pub struct SignIn {
    #[transform(lowercase)]
    #[validate(required, email)]
    email: String,
    #[validate(required)]
    password: Password,
}

/// The sign-in page. Only a Served Loom has one: any other acts as the implicit User.
#[laravel::auth::page(login)]
pub async fn create(auth: Auth<User>) -> laravel::Result<Response> {
    if !is_served() || auth.check().await? {
        return Ok(Response::new(redirect!(home::show)));
    }

    Ok(Response::new(inertia::render("SignIn", props! {})))
}

/// Signs a User in, for as long as the session lasts: about a month. The framework's remember-me
/// cookie would outlive that by a year, and a session in the database can be revoked. Failed
/// attempts are limited per email and address, so passwords can't be guessed at speed.
pub async fn store(auth: Auth<User>, sign_in: ValidRequest<SignIn>) -> laravel::Result<Redirect> {
    if !is_served() {
        return Ok(redirect!(home::show));
    }

    let limit = Limit::per_minute(5);
    let key = format!("sign-in:{}|{}", sign_in.email, sign_in.request().ip());

    rate_limit::check(&key, limit).await??;

    let user = auth
        .validate(&sign_in.email, &sign_in.password)
        .await?
        .filter(User::can_sign_in);

    let Some(user) = user else {
        rate_limit::hit(&key, limit).await?;
        invalid!(email => "These credentials do not match our records.");
    };

    rate_limit::clear(&key).await?;
    auth.login(&user).await?;

    Ok(Redirect::intended(home::show, ()))
}

/// Signs the User out.
pub async fn destroy(auth: Auth<User>, inertia: Inertia) -> laravel::Result<Redirect> {
    if !is_served() {
        return Ok(redirect!(home::show));
    }

    auth.logout().await?;
    inertia.clear_history();

    Ok(redirect!(create))
}

fn is_served() -> bool {
    laravel::config().section::<Loom>().served
}
