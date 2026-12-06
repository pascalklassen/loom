mod handle_inertia_requests;
mod require_user;
mod served;

pub use handle_inertia_requests::{DESKTOP_MARKER, HandleInertiaRequests};
pub use require_user::{ImplicitUser, RequireUser};
pub use served::{desktop_only, served_only};
