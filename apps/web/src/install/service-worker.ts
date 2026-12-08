// The installable app (plan step 6.7): registers /sw.js in a browser, and
// opens the place a notification click names. The service worker handles
// push and notification clicks only (docs/decisions/loopback-security.md).
// The desktop window needs none of it.

import { host } from "../host.ts";

export function registerServiceWorker(open: (path: string) => void): void {
  if (host.kind !== "browser" || !("serviceWorker" in navigator)) return;
  navigator.serviceWorker.addEventListener("message", (event: MessageEvent<unknown>) => {
    const message = event.data as { type?: unknown; path?: unknown } | null;
    const path = message?.path;
    // Only a path inside Loom: "/needs-you", never "//elsewhere".
    if (message?.type === "open" && typeof path === "string" && /^\/(?!\/)/.test(path)) {
      open(path);
    }
  });
  navigator.serviceWorker.register("/sw.js").catch(() => {
    // Without it Loom still works; only installing and push need it.
  });
}
