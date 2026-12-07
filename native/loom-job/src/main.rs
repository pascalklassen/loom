//! loom-job runs one command inside a kill-on-close Job Object
//! (docs/decisions/agent-processes.md).
//!
//!     loom-job --watch <pid> -- <command> [args...]
//!
//! It puts itself in a new job before it starts anything, so every process the
//! command starts, detached or reparented, is a member too. It then waits for
//! the command or for the watched process (the Loom server), whichever ends
//! first, and exits. Its exit closes the only handle to the job, and Windows
//! ends every member still running. Killing loom-job does the same.
//!
//! The command inherits loom-job's stdin, stdout and stderr and runs with
//! `CREATE_NO_WINDOW`, so neither it nor its console children open a window.
//! loom-job exits with the command's exit code, or with one of the codes
//! below; it writes the reason to stderr.

use std::ffi::OsString;
use std::mem::{size_of, zeroed};
use std::os::windows::io::AsRawHandle;
use std::os::windows::process::CommandExt;
use std::process::{Command, exit};
use std::ptr::null;

use windows_sys::Win32::Foundation::{HANDLE, WAIT_OBJECT_0};
use windows_sys::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JobObjectExtendedLimitInformation,
    SetInformationJobObject,
};
use windows_sys::Win32::System::Threading::{
    CREATE_NO_WINDOW, GetCurrentProcess, INFINITE, OpenProcess, PROCESS_SYNCHRONIZE,
    WaitForMultipleObjects,
};

/// The arguments were not `--watch <pid> -- <command> [args...]`.
const USAGE: i32 = 0x4C4A_0001;
/// The job could not be created, or loom-job could not join it.
const JOB_FAILED: i32 = 0x4C4A_0002;
/// The command could not be started (not found, not executable).
const START_FAILED: i32 = 0x4C4A_0003;
/// The watched process was gone before the command could start, or ended first.
const WATCHED_ENDED: i32 = 0x4C4A_0004;

fn main() {
    let (watch_pid, command, args) = parse(std::env::args_os().skip(1)).unwrap_or_else(|| {
        eprintln!("loom-job: usage: loom-job --watch <pid> -- <command> [args...]");
        exit(USAGE)
    });

    // Neither handle is inheritable, so no child can keep the job open.
    if let Err(step) = join_kill_on_close_job() {
        eprintln!("loom-job: {step} failed: {}", std::io::Error::last_os_error());
        exit(JOB_FAILED);
    }
    let watched = unsafe { OpenProcess(PROCESS_SYNCHRONIZE, 0, watch_pid) };
    if watched.is_null() {
        eprintln!("loom-job: the watched process {watch_pid} is gone");
        exit(WATCHED_ENDED);
    }

    let mut child = match Command::new(&command)
        .args(&args)
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
    {
        Ok(child) => child,
        Err(error) => {
            eprintln!("loom-job: cannot start {}: {error}", command.to_string_lossy());
            exit(START_FAILED);
        }
    };

    let handles: [HANDLE; 2] = [child.as_raw_handle() as HANDLE, watched];
    let woke = unsafe { WaitForMultipleObjects(2, handles.as_ptr(), 0, INFINITE) };
    if woke == WAIT_OBJECT_0 {
        let status = child.wait().expect("the command has exited");
        exit(status.code().unwrap_or(1));
    }
    // The server is gone (or the wait failed): exiting closes the job.
    exit(WATCHED_ENDED);
}

fn parse(mut args: impl Iterator<Item = OsString>) -> Option<(u32, OsString, Vec<OsString>)> {
    if args.next()? != "--watch" {
        return None;
    }
    let pid = args.next()?.to_str()?.parse().ok()?;
    if args.next()? != "--" {
        return None;
    }
    let command = args.next()?;
    Some((pid, command, args.collect()))
}

fn join_kill_on_close_job() -> Result<(), &'static str> {
    unsafe {
        let job = CreateJobObjectW(null(), null());
        if job.is_null() {
            return Err("CreateJobObjectW");
        }
        let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = zeroed();
        // No BREAKAWAY_OK: MSYS and Cygwin runtimes break every child away when
        // a job allows it, which would let Git Bash's children escape.
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        if SetInformationJobObject(
            job,
            JobObjectExtendedLimitInformation,
            &limits as *const _ as *const _,
            size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
        ) == 0
        {
            return Err("SetInformationJobObject");
        }
        if AssignProcessToJobObject(job, GetCurrentProcess()) == 0 {
            return Err("AssignProcessToJobObject");
        }
        // The handle stays open until this process exits; closing it ends the job.
        Ok(())
    }
}
