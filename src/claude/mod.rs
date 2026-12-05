//! Loom's only way to Claude Code: it starts the installed CLI and speaks its two-way stream-json
//! protocol over stdin and stdout. The protocol has no published wire spec, so everything Loom
//! knows about it lives in this module, and anything it doesn't recognise is ignored.

pub mod auth;
pub mod process;
pub mod protocol;

pub use process::{Claude, Launch, Output};
pub use protocol::{Block, Incoming, Role};
