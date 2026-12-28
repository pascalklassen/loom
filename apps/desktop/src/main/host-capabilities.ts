// The main side of the preload's capabilities. Each handler answers only the
// window's own top frame on the server's origin, so a page the window was
// somehow steered to can't open native dialogs.

import {
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  powerMonitor,
  type IpcMainInvokeEvent,
} from "electron";
import type { StartAtSignIn } from "./start-at-sign-in.ts";
import { menuPointFromPage, overlayFromPage, pageDrawsTitleBar } from "./title-bar.ts";

/** What the window reports as its presence. */
interface SystemPresence {
  /** Milliseconds since the last input anywhere on the computer; null when
   * the system can't tell, and the page counts its own input instead. */
  idleMs: number | null;
  /** The screen is locked or the computer is going to sleep. */
  locked: boolean;
}

export function installHostCapabilities(
  origin: () => string,
  startAtSignIn: StartAtSignIn | null,
): void {
  ipcMain.handle("loom:pick-folder", async (event) => {
    const window = trustedWindow(event, origin());
    if (!window) throw new Error("Not available to this page");
    const result = await dialog.showOpenDialog(window, {
      title: "Choose a repository folder",
      properties: ["openDirectory"],
    });
    return result.canceled ? null : (result.filePaths[0] ?? null);
  });

  // "Start Loom when I sign in": null where this Loom can't offer it.
  ipcMain.handle("loom:start-at-sign-in", (event) => {
    if (!trustedWindow(event, origin())) throw new Error("Not available to this page");
    return startAtSignIn?.read() ?? null;
  });
  ipcMain.handle("loom:set-start-at-sign-in", (event, on: unknown) => {
    if (!trustedWindow(event, origin()) || !startAtSignIn) {
      throw new Error("Not available to this page");
    }
    if (typeof on !== "boolean") throw new Error("Not a switch's state");
    startAtSignIn.set(on);
    return startAtSignIn.read();
  });

  // The title bar the page draws (title-bar.ts): the application menu opens
  // under its "…" button, and the window's buttons take its colours.
  if (pageDrawsTitleBar) {
    ipcMain.handle("loom:show-app-menu", (event, at: unknown) => {
      const window = trustedWindow(event, origin());
      if (!window) throw new Error("Not available to this page");
      const point = menuPointFromPage(at, event.sender.getZoomFactor());
      Menu.getApplicationMenu()?.popup({ window, ...point });
    });
    ipcMain.handle("loom:set-title-bar", (event, request: unknown) => {
      const window = trustedWindow(event, origin());
      if (!window) throw new Error("Not available to this page");
      const overlay = overlayFromPage(request, event.sender.getZoomFactor());
      if (!overlay) throw new Error("Not a title bar");
      window.setTitleBarOverlay(overlay);
    });
  }

  // The system's idle time and lock, for presence. Main only reads them; the
  // page reports them to the server like any client.
  let locked = false;
  let asleep = false;
  // On Linux, idle time depends on the desktop: where it can't be read,
  // Electron says 0 seconds forever, which would count the person present
  // for good. It counts whole seconds, so a working one reads above 0 after
  // any quiet second; until it has, it isn't trusted.
  let idleReadable = process.platform !== "linux";
  const idleMs = (): number | null => {
    const seconds = powerMonitor.getSystemIdleTime();
    if (seconds > 0) idleReadable = true;
    return idleReadable ? seconds * 1000 : null;
  };
  const read = (): SystemPresence => ({
    idleMs: idleMs(),
    locked: locked || asleep || powerMonitor.getSystemIdleState(1) === "locked",
  });
  ipcMain.handle("loom:system-presence", (event) => {
    if (!trustedWindow(event, origin())) throw new Error("Not available to this page");
    return read();
  });
  const changed = () => {
    for (const window of BrowserWindow.getAllWindows()) {
      const url = window.webContents.getURL();
      if (URL.canParse(url) && new URL(url).origin === origin()) {
        window.webContents.send("loom:system-presence-changed", read());
      }
    }
  };
  powerMonitor.on("lock-screen", () => {
    locked = true;
    changed();
  });
  powerMonitor.on("unlock-screen", () => {
    locked = false;
    changed();
  });
  powerMonitor.on("suspend", () => {
    asleep = true;
    changed();
  });
  powerMonitor.on("resume", () => {
    asleep = false;
    changed();
  });
}

function trustedWindow(event: IpcMainInvokeEvent, origin: string): BrowserWindow | null {
  const frame = event.senderFrame;
  if (!frame || frame.parent !== null) return null;
  if (!URL.canParse(frame.url) || new URL(frame.url).origin !== origin) return null;
  return BrowserWindow.fromWebContents(event.sender);
}
