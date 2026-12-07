// The window stays on the server's origin (docs/decisions/loopback-security.md,
// "Window"). Pure, so the rules are testable without Electron.

/** Whether the window may navigate to `url`: only within `origin`. */
export function mayNavigate(url: string, origin: string): boolean {
  return URL.canParse(url) && new URL(url).origin === origin;
}

/** Whether a link the page tries to open in a new window goes to the OS browser. */
export function opensExternally(url: string): boolean {
  return URL.canParse(url) && new URL(url).protocol === "https:";
}
