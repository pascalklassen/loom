// What the page's host offers beyond a browser tab (docs/decisions/
// one-wire.md, "capabilities"). The desktop preload sets `window.loomHost`; in
// a browser it is missing and every capability is absent.

export type Capability = "folderPicker" | "systemPresence" | "filePaths";

interface SystemPresence {
  idleMs: number | null;
  locked: boolean;
}

interface LoomHost {
  capabilities(): readonly string[];
  pickFolder?(): Promise<string | null>;
  pathForFile?(file: File): string;
  systemPresence?(): Promise<SystemPresence>;
  onSystemPresenceChange?(listener: (presence: SystemPresence) => void): () => void;
}

const loomHost = (globalThis as { loomHost?: LoomHost }).loomHost;

export const host = {
  /** Which kind of client this page is, as a Waiting point's answer names it. */
  kind: loomHost ? ("desktop" as const) : ("browser" as const),
  has(capability: Capability): boolean {
    return loomHost?.capabilities().includes(capability) ?? false;
  },
  /**
   * Input anywhere on the computer and the lock (the desktop window), for
   * presence; undefined in a browser.
   */
  system: loomHost?.systemPresence
    ? {
        read: () => loomHost.systemPresence!(),
        onChange: (listener: () => void) => loomHost.onSystemPresenceChange?.(listener) ?? noop,
      }
    : undefined,
  /**
   * Where a file dropped from the computer lies on it (the desktop window);
   * null in a browser, which uploads the file's bytes instead.
   */
  pathForFile(file: File): string | null {
    return loomHost?.pathForFile?.(file) || null;
  },
  /** The folder the person chose, or null when they cancelled. */
  pickFolder(): Promise<string | null> {
    if (!loomHost?.pickFolder) return Promise.reject(new Error("No folder picker here"));
    return loomHost.pickFolder();
  },
};

function noop(): void {}
