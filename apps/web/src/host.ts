// What the page's host offers beyond a browser tab (docs/decisions/
// one-wire.md, "capabilities"). The desktop preload sets `window.loomHost`; in
// a browser it is missing and every capability is absent.

export type Capability = "folderPicker";

interface LoomHost {
  capabilities(): readonly string[];
  pickFolder?(): Promise<string | null>;
}

const loomHost = (globalThis as { loomHost?: LoomHost }).loomHost;

export const host = {
  /** Which kind of client this page is, as a Waiting point's answer names it. */
  kind: loomHost ? ("desktop" as const) : ("browser" as const),
  has(capability: Capability): boolean {
    return loomHost?.capabilities().includes(capability) ?? false;
  },
  /** The folder the person chose, or null when they cancelled. */
  pickFolder(): Promise<string | null> {
    if (!loomHost?.pickFolder) return Promise.reject(new Error("No folder picker here"));
    return loomHost.pickFolder();
  },
};
