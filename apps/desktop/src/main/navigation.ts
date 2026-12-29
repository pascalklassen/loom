// The window stays on the server's origin. Pure, so the rules are testable
// without Electron.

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

/** Whether a link the page tries to open in a new window goes to the OS browser. */
export function opensExternally(url: string): boolean {
  return URL.canParse(url) && new URL(url).protocol === "https:";
}
