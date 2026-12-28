// Whether the person can see a tray. Windows and macOS always have one. On
// Linux it depends on the desktop (GNOME has none without an extension), and a
// Loom that hid itself there could not be found again.

import { execFile } from "node:child_process";

/** At sign-in, a desktop may start Loom before its own panel. */
const panelWaitMs = 15_000;
const pollMs = 500;

/** Whether an icon in the tray shows now. */
export async function systemHasTray(): Promise<boolean> {
  // The end-to-end tests say so themselves (e2e/tray.spec.ts).
  if (process.env.LOOM_E2E_TRAY) return process.env.LOOM_E2E_TRAY === "1";
  return process.platform !== "linux" || (await panelShowsIcons());
}

/** Waits for a desktop that is still starting to show its tray; false if none does. */
export async function waitForTray(stillWanted: () => boolean): Promise<boolean> {
  const until = process.env.LOOM_E2E_TRAY ? 0 : Date.now() + panelWaitMs;
  for (;;) {
    if (await systemHasTray()) return true;
    if (Date.now() >= until || !stillWanted()) return false;
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
}

/**
 * Asks the session's bus whether a panel shows StatusNotifierItems, which is
 * what Electron's tray icon is. busctl comes with systemd; without it, or
 * without a bus, the answer is no. A panel that knows only the older X11 tray
 * counts as none too: closing then quits, as it always did.
 */
function panelShowsIcons(): Promise<boolean> {
  const watcher = "org.kde.StatusNotifierWatcher";
  const property = ["/StatusNotifierWatcher", watcher, "IsStatusNotifierHostRegistered"];
  return new Promise((resolve) => {
    execFile(
      "busctl",
      ["--user", "--auto-start=no", "--timeout=2", "get-property", watcher, ...property],
      { timeout: 3000 },
      (error, stdout) => resolve(!error && stdout.trim() === "b true"),
    );
  });
}
