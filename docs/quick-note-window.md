# The Quick note window

In the desktop app, `Ctrl+Alt+N` opens the Quick note box in a small window, whatever
program is in front. The shortcut is changed in Settings → Keyboard. It isn't offered in a
browser, which can't take a shortcut from other programs.

What depends on the system is in `apps/desktop/src/main/quick-note-shortcut.ts` and
`quick-note-placing.ts`, with unit tests. The rules come from Electron's documentation and
source (45.6.1, Chromium 156), which each comment names.

## What was tried

| System | Tried |
|---|---|
| Linux, X11 | Yes, by hand: Xvfb, Xorg with two screens, Openbox, xterm in front |
| Linux, Wayland | Only that Loom starts and what Settings says, under Weston, which has no portal for shortcuts |
| Windows | **No.** Built from the documentation and the source |
| macOS | **No.** Loom isn't packaged for it |

On X11 this worked: the shortcut with Loom's window open, closed to the tray, and started
in the tray; the first letters typed right after the shortcut; `Ctrl+Enter` and `Esc`, after
which xterm had the keyboard again; the first question about the daily notes; the screen
with the pointer on it, of two; and a second Loom, whose Settings said that the shortcut was
taken until it got another.

**One thing is not clean there:** in about a third of the openings, recorded at 60 pictures a
second, the window showed one picture in the desktop's light grey before its own. X11 paints
that itself before the page's first picture; neither a compositor (picom) nor a transparent
window ended it.

`e2e/quick-note-window.spec.ts` covers the same with a stand-in for the system's shortcuts,
since no test can press a key outside Loom.

## To try on Windows

1. Press `Ctrl+Alt+N` in another program and type at once: every letter lands in the box.
2. `Esc`, and also `Ctrl+Enter`: the next key goes to the program from before, and Loom's own
   window stays behind it. Electron hides a window there without passing the focus on, so
   Loom does that itself (`leave`).
3. The same with Loom in the tray, with a program that fills the screen, and with one
   that runs as administrator: Windows may keep a shortcut from Loom there.
4. Two screens with different scales: it opens on the one with the pointer, 520 by 420.
5. No flash as it opens, with Loom dark while Windows is light.
6. Another program that has the shortcut before Loom starts: Settings says so.

## Linux with Wayland

A program can't take keys there. Electron asks the desktop through its portal for global
shortcuts, and always says that it worked. So Settings says that the desktop decides.

- KDE gives the shortcut without asking, and GNOME asks the person first, by Electron's
  documentation.
- GNOME 50 refuses a program whose `.desktop` file isn't named like `com.example.App`.
  Loom's is `loom.desktop`, so **there the shortcut is missing**. Renaming it touches the
  installer and "Start Loom when I sign in", and is not done.
- The desktop places the window, not Loom.

## macOS

The shortcut would be `⌃⌥N`, and the window a panel, which leaves the other program active.
Electron finds letters there by an American keyboard (electron#19747).

## What it costs

The window is made once Loom has started and is hidden from then on, about 50 MB. Made at
the press, the first letters would go to the other program, and Windows lets a program take
the focus only right after its shortcut.
