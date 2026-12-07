// The main side of the preload's capabilities. Each handler answers only the
// window's own top frame on the server's origin, so a page the window was
// somehow steered to can't open native dialogs.

import { BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent } from "electron";

export function installHostCapabilities(origin: () => string): void {
  ipcMain.handle("loom:pick-folder", async (event) => {
    const window = trustedWindow(event, origin());
    if (!window) throw new Error("Not available to this page");
    const result = await dialog.showOpenDialog(window, {
      title: "Choose a repository folder",
      properties: ["openDirectory"],
    });
    return result.canceled ? null : (result.filePaths[0] ?? null);
  });
}

function trustedWindow(event: IpcMainInvokeEvent, origin: string): BrowserWindow | null {
  const frame = event.senderFrame;
  if (!frame || frame.parent !== null) return null;
  if (!URL.canParse(frame.url) || new URL(frame.url).origin !== origin) return null;
  return BrowserWindow.fromWebContents(event.sender);
}
