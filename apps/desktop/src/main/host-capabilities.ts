// The main side of the preload's capabilities. Each handler answers only the
// window's own top frame on the server's origin, so a page the window was
// somehow steered to can't open native dialogs.

import {
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  powerMonitor,
  shell,
  type IpcMainInvokeEvent,
} from "electron";
import { t } from "@loom/language";
import { print, savePdf } from "./paper.ts";
import type { KeptShortcut } from "./quick-note-shortcut.ts";
import type { QuickNoteWindow } from "./quick-note-window.ts";
import type { StartAtSignIn } from "./start-at-sign-in.ts";
import { isHexColour, menuPointFromPage, overlayFromPage, pageDrawsTitleBar } from "./title-bar.ts";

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
  {
    startAtSignIn,
    quickNote,
    quickNoteShortcut,
  }: {
    startAtSignIn: StartAtSignIn | null;
    quickNote: QuickNoteWindow;
    quickNoteShortcut: KeptShortcut;
  },
): void {
  ipcMain.handle("loom:pick-folder", async (event) => {
    const window = trustedWindow(event, origin());
    if (!window) throw new Error("Not available to this page");
    const result = await dialog.showOpenDialog(window, {
      title: t("desktop.pickFolder"),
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

  // The shortcut that opens the Quick note box from any program, for Settings.
  ipcMain.handle("loom:quick-note-shortcut", (event) => {
    if (!trustedWindow(event, origin())) throw new Error("Not available to this page");
    return quickNoteShortcut.read();
  });
  ipcMain.handle("loom:set-quick-note-shortcut", (event, chord: unknown) => {
    if (!trustedWindow(event, origin())) throw new Error("Not available to this page");
    if (typeof chord !== "string") throw new Error("Not a shortcut");
    return quickNoteShortcut.set(chord);
  });
  // What that window's page says of itself (quick-note-window.ts).
  ipcMain.handle("loom:quick-note-painted", (event, background: unknown) => {
    const window = trustedWindow(event, origin());
    if (window && isHexColour(background)) quickNote.painted(window, background);
  });
  ipcMain.handle("loom:close-quick-note", (event) => {
    const window = trustedWindow(event, origin());
    if (window) quickNote.close(window);
  });

  // A Page on paper (paper.ts).
  ipcMain.handle("loom:print", async (event) => {
    if (!trustedWindow(event, origin())) throw new Error("Not available to this page");
    await print(event.sender);
  });
  /** The only file the page can have opened. */
  let savedPdf: string | null = null;
  ipcMain.handle("loom:save-pdf", async (event, name: unknown) => {
    const window = trustedWindow(event, origin());
    if (!window || typeof name !== "string") throw new Error("Not available to this page");
    const file = await savePdf(window, name);
    if (file !== null) savedPdf = file;
    return file;
  });
  ipcMain.handle("loom:open-pdf", async (event) => {
    if (!trustedWindow(event, origin())) throw new Error("Not available to this page");
    if (savedPdf !== null) await shell.openPath(savedPdf);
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
