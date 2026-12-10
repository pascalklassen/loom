//! Linux: loom-job is a child subreaper that ends whatever the command leaves.
//!
//! - It makes itself a child subreaper, so a descendant orphaned by its parent,
//!   even one that started its own session, is reparented to loom-job rather
//!   than to init. Every process the command starts stays under loom-job.
//! - It asks for SIGTERM when its parent, the Loom server, dies
//!   (`PR_SET_PDEATHSIG`), then checks the server is still its parent, in case
//!   it died first. So `--watch` must name loom-job's parent, and the server
//!   must start loom-job from its main thread: the signal comes when the
//!   thread that started it ends.
//! - It starts the command in a process group of its own, so a terminal's
//!   Ctrl+C reaches the server but not the command.
//! - When the command ends, when the server dies, or on SIGTERM, it sends
//!   SIGTERM to every process left under it, waits up to `--kill-grace-ms`
//!   for them to go, sends SIGKILL to what remains, and exits as the command
//!   did: with its exit code, or by the signal that ended it.
//!
//! loom-job blocks SIGINT, SIGHUP and SIGQUIT: a terminal's signals are the
//! server's to act on, and SIGTERM from the server, or the server's death, ends
//! the tree. The command starts with no signal blocked.
//!
//! When fd 3 is open, loom-job reports there, once, whether the command
//! started: `ok`, or the reason it could not, then closes it. Its exit code
//! alone can't say, since the command's own codes use the same byte.

use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{self, Write};
use std::mem::zeroed;
use std::os::fd::FromRawFd;
use std::os::unix::process::CommandExt;
use std::process::{Command, exit};
use std::ptr::null_mut;
use std::thread::sleep;
use std::time::{Duration, Instant};

use libc::{c_int, pid_t, sigset_t};

use crate::Args;

/// The arguments were wrong, or loom-job could not set itself up. The reason
/// is on stderr, and on fd 3 for a failed setup.
pub const USAGE: i32 = 125;
/// The command could not be started (not found, not executable).
const START_FAILED: i32 = 127;
/// The server was gone before the command could start.
const WATCHED_ENDED: i32 = 125;

pub fn run(
    Args {
        watch_pid,
        kill_grace_ms,
        command,
        args,
    }: Args,
) -> ! {
    let mut report = StatusPipe::open();

    // Signals are taken with sigwaitinfo, never by a handler. Blocked before
    // the command exists, so none is missed.
    let stop_signals = signal_set(&[libc::SIGTERM, libc::SIGCHLD]);
    let blocked = signal_set(&[
        libc::SIGTERM,
        libc::SIGCHLD,
        libc::SIGINT,
        libc::SIGHUP,
        libc::SIGQUIT,
    ]);
    let set_up = unsafe {
        if libc::prctl(libc::PR_SET_CHILD_SUBREAPER, 1, 0, 0, 0) != 0 {
            Err("PR_SET_CHILD_SUBREAPER")
        } else if libc::pthread_sigmask(libc::SIG_BLOCK, &blocked, null_mut()) != 0 {
            Err("pthread_sigmask")
        } else if libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGTERM, 0, 0, 0) != 0 {
            Err("PR_SET_PDEATHSIG")
        } else {
            Ok(())
        }
    };
    if let Err(step) = set_up {
        report.fail(&format!("{step} failed: {}", io::Error::last_os_error()));
        exit(USAGE);
    }
    // The server may have died before PR_SET_PDEATHSIG took effect.
    if unsafe { libc::getppid() } as u32 != watch_pid {
        report.fail(&format!("the watched process {watch_pid} is gone"));
        exit(WATCHED_ENDED);
    }

    // The command would inherit loom-job's blocked signals, so SIGTERM would
    // never reach it; std doesn't clear the mask. (It does restore SIGPIPE.)
    let unblocked = signal_set(&[]);
    let mut spawn = Command::new(&command);
    spawn.args(&args).process_group(0);
    // Safety: pthread_sigmask is async-signal-safe, and the set is made before
    // the fork.
    unsafe {
        spawn.pre_exec(move || {
            match libc::pthread_sigmask(libc::SIG_SETMASK, &unblocked, null_mut()) {
                0 => Ok(()),
                code => Err(io::Error::from_raw_os_error(code)),
            }
        });
    }
    let child = match spawn.spawn() {
        Ok(child) => child,
        Err(error) => {
            report.fail(&format!(
                "cannot start {}: {error}",
                command.to_string_lossy()
            ));
            exit(START_FAILED);
        }
    };
    report.ok();
    let command_pid = child.id() as pid_t;
    // Reaped below with waitpid, not through `child`.
    drop(child);

    let mut command_status = None;
    loop {
        match wait_for_signal(&stop_signals, None) {
            Some(libc::SIGCHLD) => {
                reap(command_pid, &mut command_status);
                if command_status.is_some() {
                    break;
                }
            }
            // SIGTERM: from Loom, or because the server died.
            Some(_) => break,
            None => {}
        }
    }

    end_descendants(
        Duration::from_millis(kill_grace_ms),
        command_pid,
        &mut command_status,
    );
    exit_as(command_status)
}

/// fd 3, when the server opened it, for the one start report.
struct StatusPipe(Option<File>);

impl StatusPipe {
    fn open() -> Self {
        // Not inherited by the command: it would hold the pipe open.
        let open = unsafe { libc::fcntl(3, libc::F_SETFD, libc::FD_CLOEXEC) } == 0;
        StatusPipe(open.then(|| unsafe { File::from_raw_fd(3) }))
    }

    fn ok(&mut self) {
        if let Some(mut pipe) = self.0.take() {
            let _ = pipe.write_all(b"ok\n");
        }
    }

    fn fail(&mut self, why: &str) {
        eprintln!("loom-job: {why}");
        if let Some(mut pipe) = self.0.take() {
            let _ = writeln!(pipe, "{why}");
        }
    }
}

fn signal_set(signals: &[c_int]) -> sigset_t {
    unsafe {
        let mut set: sigset_t = zeroed();
        libc::sigemptyset(&mut set);
        for &signal in signals {
            libc::sigaddset(&mut set, signal);
        }
        set
    }
}

/// Waits for one of `set`'s blocked signals, at most `timeout` (None: forever).
/// None when the time ran out or the wait was interrupted.
fn wait_for_signal(set: &sigset_t, timeout: Option<Duration>) -> Option<c_int> {
    let signal = unsafe {
        let mut info: libc::siginfo_t = zeroed();
        match timeout {
            None => libc::sigwaitinfo(set, &mut info),
            Some(timeout) => {
                let spec = libc::timespec {
                    tv_sec: timeout.as_secs() as libc::time_t,
                    tv_nsec: timeout.subsec_nanos() as libc::c_long,
                };
                libc::sigtimedwait(set, &mut info, &spec)
            }
        }
    };
    (signal > 0).then_some(signal)
}

/// Reaps every child that has exited, keeping the command's wait status.
fn reap(command_pid: pid_t, command_status: &mut Option<c_int>) {
    loop {
        let mut status = 0;
        let pid = unsafe { libc::waitpid(-1, &mut status, libc::WNOHANG) };
        if pid <= 0 {
            return;
        }
        if pid == command_pid {
            *command_status = Some(status);
        }
    }
}

/// SIGTERM to everything under loom-job, then SIGKILL after `grace` to what
/// is left. Returns at once when nothing is left.
fn end_descendants(grace: Duration, command_pid: pid_t, command_status: &mut Option<c_int>) {
    let chld = signal_set(&[libc::SIGCHLD]);
    let deadline = Instant::now() + grace;
    let mut signalled = HashSet::new();
    loop {
        reap(command_pid, command_status);
        let left = descendants();
        if left.is_empty() {
            return;
        }
        // Also any that started since the last look.
        for pid in left {
            if signalled.insert(pid) {
                unsafe { libc::kill(pid, libc::SIGTERM) };
            }
        }
        let now = Instant::now();
        if now >= deadline {
            break;
        }
        // A child's exit wakes this early; a grandchild's doesn't, hence the cap.
        wait_for_signal(&chld, Some((deadline - now).min(Duration::from_millis(25))));
    }
    // A process can fork between a look and the kill, so look until none is left.
    for _ in 0..200 {
        reap(command_pid, command_status);
        let left = descendants();
        if left.is_empty() {
            return;
        }
        for pid in left {
            unsafe { libc::kill(pid, libc::SIGKILL) };
        }
        sleep(Duration::from_millis(5));
    }
    eprintln!("loom-job: some processes outlived SIGKILL");
}

/// Every live process under loom-job, from /proc. Zombies are left out: they
/// have ended, and loom-job or their parent reaps them.
fn descendants() -> Vec<pid_t> {
    let mut children: HashMap<pid_t, Vec<pid_t>> = HashMap::new();
    let mut zombies = HashSet::new();
    let Ok(entries) = fs::read_dir("/proc") else {
        return Vec::new();
    };
    for entry in entries.flatten() {
        let Some(pid) = entry
            .file_name()
            .to_str()
            .and_then(|name| name.parse::<pid_t>().ok())
        else {
            continue;
        };
        // Gone between the listing and the read: skip it.
        let Ok(stat) = fs::read_to_string(format!("/proc/{pid}/stat")) else {
            continue;
        };
        // `pid (comm) state ppid ...`; comm may hold spaces and parentheses.
        let Some(rest) = stat.rfind(')').map(|end| &stat[end + 1..]) else {
            continue;
        };
        let mut fields = rest.split_whitespace();
        let state = fields.next();
        let Some(ppid) = fields.next().and_then(|ppid| ppid.parse::<pid_t>().ok()) else {
            continue;
        };
        if state == Some("Z") || state == Some("X") {
            zombies.insert(pid);
        }
        children.entry(ppid).or_default().push(pid);
    }
    let mut found = Vec::new();
    let mut queue = vec![unsafe { libc::getpid() }];
    while let Some(parent) = queue.pop() {
        for &child in children.get(&parent).into_iter().flatten() {
            queue.push(child);
            if !zombies.contains(&child) {
                found.push(child);
            }
        }
    }
    found
}

/// Exits with the command's code, or dies of the signal that ended it.
fn exit_as(command_status: Option<c_int>) -> ! {
    let signal = match command_status {
        Some(status) if libc::WIFEXITED(status) => exit(libc::WEXITSTATUS(status)),
        Some(status) if libc::WIFSIGNALED(status) => libc::WTERMSIG(status),
        // Never reaped: it went with the tree.
        _ => libc::SIGTERM,
    };
    unsafe {
        // Dying of SIGSEGV or SIGABRT here would dump loom-job's own core.
        let no_core = libc::rlimit {
            rlim_cur: 0,
            rlim_max: 0,
        };
        libc::setrlimit(libc::RLIMIT_CORE, &no_core);
        libc::signal(signal, libc::SIG_DFL);
        let only = signal_set(&[signal]);
        libc::pthread_sigmask(libc::SIG_UNBLOCK, &only, null_mut());
        libc::raise(signal);
    }
    exit(128 + signal)
}
