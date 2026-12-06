//! Moves Efforts through their Stages, and triages a Project's Issues. Agents think, write and commit; everything that touches
//! the remote or the issue tracker, and every Gate, is done here, by Loom itself.

pub mod changes;
pub mod checkout;
pub mod commits;
pub mod documents;
pub mod efforts;
pub mod estimates;
pub mod gates;
pub mod git;
pub mod github;
pub mod handoffs;
pub mod links;
pub mod maps;
pub mod project_config;
pub mod releases;
pub mod retros;
pub mod snapshots;
pub mod tracker;
pub mod triage;
pub mod versioning;
pub mod working_copy;

pub use efforts::{message_sent, turn_ended};
