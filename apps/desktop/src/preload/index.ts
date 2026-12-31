// The only bridge into the page: what a browser tab cannot do, reported as
// capabilities. The web app works without it.

import { contextBridge, ipcRenderer, webUtils } from "electron";
import type { QuickNoteShortcut } from "@loom/contract";

const capabilities: readonly string[] = Object.freeze([
  "folderPicker",
  "systemPresence",
  "filePaths",
  // The page draws the title bar (main/title-bar.ts): on Windows only.
  ...(process.platform === "win32" ? ["titleBar"] : []),
]);

interface SystemPresence {
  idleMs: number | null;
  locked: boolean;
}

contextBridge.exposeInMainWorld("loomHost", {
  capabilities: () => capabilities,
  /** The system's folder picker: the chosen path, or null when cancelled. */
  pickFolder: (): Promise<string | null> => ipcRenderer.invoke("loom:pick-folder"),
  /**
   * Where a file dropped on the page lies on the computer, for the agent to
   * read. A page can't learn it; the sandboxed preload can, through webUtils,
   * without IPC.
   */
  pathForFile: (file: File): string => webUtils.getPathForFile(file),
  /** Opens the application menu at a point in the page, in CSS pixels. */
  showAppMenu: (at: { x: number; y: number }): Promise<void> =>
    ipcRenderer.invoke("loom:show-app-menu", at),
  /** Paints the window's buttons in the top bar's colours, as tall as it is. */
  setTitleBar: (bar: { color: string; symbolColor: string; height: number }): Promise<void> =>
    ipcRenderer.invoke("loom:set-title-bar", bar),
  /** Whether Loom starts when the person signs in; null where it can't. */
  startsAtSignIn: (): Promise<boolean | null> => ipcRenderer.invoke("loom:start-at-sign-in"),
  /** Turns that on or off, and answers how the system has it now. */
  setStartsAtSignIn: (on: boolean): Promise<boolean> =>
    ipcRenderer.invoke("loom:set-start-at-sign-in", on),
  /** The shortcut that opens the Quick note box from any program, and whether it works now. */
  quickNoteShortcut: (): Promise<QuickNoteShortcut> =>
    ipcRenderer.invoke("loom:quick-note-shortcut"),
  /** Puts another in its place, and answers how that went. */
  setQuickNoteShortcut: (chord: string): Promise<QuickNoteShortcut> =>
    ipcRenderer.invoke("loom:set-quick-note-shortcut", chord),
  /** The Quick note window's page has painted, on this background, so it can show. */
  quickNotePainted: (background: string): Promise<void> =>
    ipcRenderer.invoke("loom:quick-note-painted", background),
  /** Closes the Quick note window: the program from before has the focus again. */
  closeQuickNote: (): Promise<void> => ipcRenderer.invoke("loom:close-quick-note"),
  /** Calls `listener` with a place in Loom that the person opened from a notification. */
  onOpen: (listener: (path: string) => void): void => {
    ipcRenderer.on("loom:open", (_event: unknown, path: string) => listener(path));
  },
  /**
   * Calls `listener` with a place in Loom that is to open in a tab of this window, and whether
   * it stays behind the one that shows.
   */
  onOpenTab: (listener: (path: string, behind: boolean) => void): void => {
    ipcRenderer.on("loom:open-tab", (_event: unknown, path: string, behind: boolean) =>
      listener(path, behind),
    );
  },
  /** Opens the system's print dialog for what is on paper in this window; done once it is closed. */
  print: (): Promise<void> => ipcRenderer.invoke("loom:print"),
  /** Writes it into a PDF, where the person picks: that file, or null when cancelled. */
  savePdf: (name: string): Promise<string | null> => ipcRenderer.invoke("loom:save-pdf", name),
  /** Opens the one saved last, in the system's own program. */
  openPdf: (): Promise<void> => ipcRenderer.invoke("loom:open-pdf"),
  /** Input anywhere on the computer, and the lock: for presence. */
  systemPresence: (): Promise<SystemPresence> => ipcRenderer.invoke("loom:system-presence"),
  /** Calls `listener` when the screen locks or unlocks, or the computer sleeps or wakes. */
  onSystemPresenceChange: (listener: (presence: SystemPresence) => void): (() => void) => {
    const handler = (_event: unknown, presence: SystemPresence) => listener(presence);
    ipcRenderer.on("loom:system-presence-changed", handler);
    return () => ipcRenderer.removeListener("loom:system-presence-changed", handler);
  },
});
