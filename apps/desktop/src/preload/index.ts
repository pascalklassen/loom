// The only bridge into the page: what a browser tab cannot do, reported as
// capabilities (docs/decisions/one-wire.md). The web app works without it.

import { contextBridge } from "electron";

const capabilities: readonly string[] = Object.freeze([]);

contextBridge.exposeInMainWorld("loomHost", {
  capabilities: () => capabilities,
});
