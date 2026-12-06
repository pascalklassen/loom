use laravel::auth::{Authenticate, RequestGuard};
use laravel::container::singleton;
use laravel::http::{Middleware, Next};
use laravel::prelude::*;

use crate::config::loom::Loom;
use crate::http::handlers::sign_ins;
use crate::models::User;

/// Every web request has a current User. A Served Loom sends guests, and Users who may no longer
/// sign in, to sign in. Any other Loom acts as the implicit User, with no sign-in step.
pub struct RequireUser;

impl Middleware for RequireUser {
    async fn handle(&self, request: Request, next: Next) -> laravel::Result<Response> {
        if !laravel::config().section::<Loom>().served {
            return Authenticate::via::<ImplicitUser>().handle(request, next).await;
        }

        let user: Option<User> = request.user().await?;

        if user.is_some_and(|user| !user.can_sign_in()) {
            return Ok(Response::new(redirect!(sign_ins::create)));
        }

        Authenticate.handle(request, next).await
    }
}

/// Authenticates every request as the implicit User.
#[singleton]
pub struct ImplicitUser;

impl RequestGuard for ImplicitUser {
    type User = User;

    async fn user(&self, _: &Request) -> laravel::Result<Option<User>> {
        Ok(Some(User::find_implicit().await?))
    }
}
