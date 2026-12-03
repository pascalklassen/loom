//! The console a Windows GUI program doesn't have. Loom needs one anyway: its server shuts down
//! gracefully only on Ctrl+C, and without a console to share, every `git`, `gh` and Gate shell it
//! starts would open a console window of its own.

use std::path::Path;

/// Gives this process a console nobody sees, and says whether it got one.
#[cfg(windows)]
pub fn attach_hidden() -> bool {
    use std::os::windows::process::CommandExt;
    use std::process::{Command, Stdio};

    use windows_sys::Win32::System::Console::AttachConsole;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    // A console program started without a window gets a console no one sees. This process joins
    // it, and the console outlives the program, since this process still uses it.
    let Ok(mut host) = Command::new("cmd.exe")
        .args(["/d", "/q", "/k"])
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
    else {
        return false;
    };

    let mut attached = false;

    for _ in 0..20 {
        // SAFETY: a plain call with a process id; no memory is shared.
        if unsafe { AttachConsole(host.id()) } != 0 {
            attached = true;
            break;
        }

        std::thread::sleep(std::time::Duration::from_millis(25));
    }

    let _ = host.kill();
    let _ = host.wait();
    attached
}

#[cfg(not(windows))]
pub fn attach_hidden() -> bool {
    false
}

/// Sends what this process writes to its standard output and error to `log`, as `loom start` does.
#[cfg(windows)]
pub fn write_output_to(log: &Path) {
    use std::os::windows::io::IntoRawHandle;

    use windows_sys::Win32::System::Console::{STD_ERROR_HANDLE, STD_OUTPUT_HANDLE, SetStdHandle};

    if let Some(folder) = log.parent() {
        let _ = std::fs::create_dir_all(folder);
    }

    let Ok(file) = std::fs::OpenOptions::new().create(true).append(true).open(log) else {
        return;
    };
    // Standard output and error keep the handle for as long as the process runs.
    let handle = file.into_raw_handle();

    // SAFETY: the handle is a file this process opened and never closes.
    unsafe {
        SetStdHandle(STD_OUTPUT_HANDLE, handle);
        SetStdHandle(STD_ERROR_HANDLE, handle);
    }
}

#[cfg(not(windows))]
pub fn write_output_to(_log: &Path) {}

/// Tells the user something went wrong before there is a window to show it in.
#[cfg(windows)]
pub fn alert(message: &str) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{MB_ICONERROR, MB_OK, MessageBoxW};

    let wide = |text: &str| text.encode_utf16().chain([0]).collect::<Vec<u16>>();
    let (text, title) = (wide(message), wide("Loom"));

    // SAFETY: both strings are NUL-terminated and outlive the call.
    unsafe {
        MessageBoxW(
            std::ptr::null_mut(),
            text.as_ptr(),
            title.as_ptr(),
            MB_OK | MB_ICONERROR,
        );
    }
}

#[cfg(not(windows))]
pub fn alert(message: &str) {
    eprintln!("{message}");
}
