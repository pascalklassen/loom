//! loom-job runs one command so that nothing it starts outlives it, or the
//! Loom server that started it (docs/decisions/agent-processes.md).
//!
//!     loom-job --watch <pid> [--kill-grace-ms <ms>] -- <command> [args...]
//!
//! `<pid>` is the Loom server. The command inherits loom-job's stdin, stdout
//! and stderr. loom-job exits with the command's exit code once the command
//! and everything it started are gone.
//!
//! - Windows (`windows.rs`): a kill-on-close Job Object. Ending loom-job ends
//!   every process in the job at once; `--kill-grace-ms` is ignored.
//! - Linux (`linux.rs`): a child subreaper. On SIGTERM, on the server's death
//!   or when the command ends, loom-job sends SIGTERM to every process left
//!   under it, and SIGKILL to what remains after `--kill-grace-ms` (2000 by
//!   default).

use std::ffi::OsString;
use std::process::exit;

#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "linux")]
use linux as platform;
#[cfg(windows)]
mod windows;
#[cfg(windows)]
use windows as platform;

/// The parsed command line.
pub struct Args {
    /// The Loom server's pid.
    pub watch_pid: u32,
    /// How long processes get between SIGTERM and SIGKILL (Linux only).
    pub kill_grace_ms: u64,
    pub command: OsString,
    pub args: Vec<OsString>,
}

fn main() {
    let args = parse(std::env::args_os().skip(1)).unwrap_or_else(|| {
        eprintln!(
            "loom-job: usage: loom-job --watch <pid> [--kill-grace-ms <ms>] -- <command> [args...]"
        );
        exit(platform::USAGE)
    });
    platform::run(args)
}

fn parse(mut args: impl Iterator<Item = OsString>) -> Option<Args> {
    if args.next()? != "--watch" {
        return None;
    }
    let watch_pid = args.next()?.to_str()?.parse().ok()?;
    let mut kill_grace_ms = 2000;
    let mut next = args.next()?;
    if next == "--kill-grace-ms" {
        kill_grace_ms = args.next()?.to_str()?.parse().ok()?;
        next = args.next()?;
    }
    if next != "--" {
        return None;
    }
    let command = args.next()?;
    Some(Args {
        watch_pid,
        kill_grace_ms,
        command,
        args: args.collect(),
    })
}
