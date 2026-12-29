// The person signs out of Windows, or it shuts down. Windows tells only
// windows of it (WM_ENDSESSION): Electron sends no `before-quit` or `quit`
// then, its `powerMonitor` no `shutdown`, and without a window it isn't told
// at all. Loom has none in the tray, so one that never shows listens for it.

import { BaseWindow } from "electron";

/** Kept referenced for as long as Loom runs. */
let listener: BaseWindow | null = null;

/**
 * Calls `ended` when Windows ends the session, window or not; Windows ends Loom
 * right after that. Elsewhere it never does: those systems tell the app.
 */
export function onSessionEnd(ended: () => void): void {
  if (process.platform !== "win32") return;
  listener = new BaseWindow({ show: false, skipTaskbar: true, focusable: false });
  listener.on("session-end", ended);
  listener.on("closed", () => (listener = null));
}
