// A reminder as a notification of the system's, so that it is seen while Loom is in the
// tray or behind other windows. In front of the person Loom shows it itself, as a toast.

import type { HostReminder } from "@loom/contract";
import { app, Notification } from "electron";

/** By their reminder's id. A collected one no longer answers a click. */
const shown = new Map<string, Notification>();
/** Windows says that one closed as it goes to the notification center, where it can still be clicked. */
const mostKept = 50;

/** Windows shows notifications only of an app that it knows by name: the installer's `appId`. */
export function nameForNotifications(): void {
  if (process.platform !== "win32") return;
  app.setAppUserModelId(app.isPackaged ? "app.loom.desktop" : process.execPath);
}

/** `open` is called with what the person clicked. */
export function showReminder(reminder: HostReminder, open: (reminder: HostReminder) => void): void {
  if (!Notification.isSupported()) return;
  const { id, title, body } = reminder;
  const notification = new Notification({ title, body });
  notification.on("click", () => {
    shown.delete(id);
    open(reminder);
  });
  notification.on("failed", (_event, why) => {
    console.error("[desktop] The system refused a notification:", why);
  });
  shown.delete(id);
  shown.set(id, notification);
  for (const oldest of shown.keys()) {
    if (shown.size <= mostKept) break;
    shown.delete(oldest);
  }
  notification.show();
}
