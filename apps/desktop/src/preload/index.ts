// The only bridge into the page: what a browser tab cannot do, reported as
// capabilities (docs/decisions/one-wire.md). The web app works without it.

import { contextBridge, ipcRenderer } from "electron";

const capabilities: readonly string[] = Object.freeze(["folderPicker", "systemPresence"]);

interface SystemPresence {
  idleMs: number | null;
  locked: boolean;
}

contextBridge.exposeInMainWorld("loomHost", {
  capabilities: () => capabilities,
  /** The system's folder picker: the chosen path, or null when cancelled. */
  pickFolder: (): Promise<string | null> => ipcRenderer.invoke("loom:pick-folder"),
  /** Input anywhere on the computer, and the lock: for presence. */
  systemPresence: (): Promise<SystemPresence> => ipcRenderer.invoke("loom:system-presence"),
  /** Calls `listener` when the screen locks or unlocks, or the computer sleeps or wakes. */
  onSystemPresenceChange: (listener: (presence: SystemPresence) => void): (() => void) => {
    const handler = (_event: unknown, presence: SystemPresence) => listener(presence);
    ipcRenderer.on("loom:system-presence-changed", handler);
    return () => ipcRenderer.removeListener("loom:system-presence-changed", handler);
  },
});
