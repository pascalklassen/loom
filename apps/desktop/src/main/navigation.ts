// The window stays on the server's origin. Pure, so the rules are testable
// without Electron.

import { webAddress } from "@loom/contract";

/** Whether the window may navigate to `url`: only within `origin`. */
export function mayNavigate(url: string, origin: string): boolean {
  return URL.canParse(url) && new URL(url).origin === origin;
}

/**
 * Whether what is at `url` may have what it asks for, such as notifications or the
 * microphone. Loom's own page may, which some requests don't name. A website that shows in a
 * Page may fill the screen and play what is protected, and nothing else.
 */
export function mayHave(permission: string, url: string | undefined, origin: string): boolean {
  if (!url || !URL.canParse(url) || mayNavigate(url, origin)) return true;
  return permission === "fullscreen" || permission === "mediaKeySystem";
}

/** Whether a link opens in a window of Loom's own: a PDF in a Page, which the OS browser isn't signed in for. */
export function opensInLoom(url: string, origin: string): boolean {
  return (
    mayNavigate(url, origin) &&
    /^\/attachments\/[0-9a-f]{64}\/[^/]+\.pdf$/i.test(new URL(url).pathname)
  );
}

/** What the server answers itself, by an address's first part: files, and what the page asks it for. */
const servers = new Set(["attachments", "auth", "exports", "login", "rpc", "ws"]);

/** Whether an address is a place in Loom, which another window can show: a Page, a chat, Home. */
export function isPlace(url: string, origin: string): boolean {
  if (!mayNavigate(url, origin)) return false;
  const parts = new URL(url).pathname.split("/");
  // As the server has it: a path with an ending is a file (apps/server/src/web.ts).
  return !servers.has(parts[1]!) && !parts.at(-1)!.includes(".");
}

/**
 * The address of a link the page tries to open in a new window, for the system's own
 * program: the browser, the mail or the phone. Null for any that a link in a Page may
 * not have, and for one in Loom, where the system's browser isn't signed in.
 */
export function opensExternally(url: string, origin: string): string | null {
  return mayNavigate(url, origin) ? null : webAddress(url);
}
