// The only bridge into the page: what a browser tab cannot do, reported as
// capabilities (docs/decisions/one-wire.md). The web app works without it.

import { contextBridge, ipcRenderer } from "electron";

const capabilities: readonly string[] = Object.freeze(["folderPicker"]);

contextBridge.exposeInMainWorld("loomHost", {
  capabilities: () => capabilities,
  /** The system's folder picker: the chosen path, or null when cancelled. */
  pickFolder: (): Promise<string | null> => ipcRenderer.invoke("loom:pick-folder"),
});
