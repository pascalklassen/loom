// The window stays on the server's origin. Pure, so the rules are testable
// without Electron.

import { webAddress } from "@loom/pages/web-address";

/** Whether the window may navigate to `url`: only within `origin`. */
export function mayNavigate(url: string, origin: string): boolean {
  return URL.canParse(url) && new URL(url).origin === origin;
}

/** Whether a link opens in a window of Loom's own: a PDF in a Page, which the OS browser isn't signed in for. */
export function opensInLoom(url: string, origin: string): boolean {
  return (
    mayNavigate(url, origin) &&
    /^\/attachments\/[0-9a-f]{64}\/[^/]+\.pdf$/i.test(new URL(url).pathname)
  );
}

/**
 * The address of a link the page tries to open in a new window, for the system's own
 * program: the browser, the mail or the phone. Null for any that a link in a Page may
 * not have, and for a place in Loom, where the system's browser isn't signed in.
 */
export function opensExternally(url: string, origin: string): string | null {
  return mayNavigate(url, origin) ? null : webAddress(url);
}
