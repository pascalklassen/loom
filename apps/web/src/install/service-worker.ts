// The installable app (plan step 6.7): registers /sw.js in a browser, and
// opens the place a notification click names. The service worker handles
// push and notification clicks only (docs/decisions/loopback-security.md).
// The desktop window needs none of it.

import { host } from "../host.ts";

export function registerServiceWorker(
  open: (path: string) => void,
  openWaiting: () => Promise<{ waitingId: string }[]>,
): void {
  if (host.kind !== "browser" || !("serviceWorker" in navigator)) return;
  // Loom sends no silent pushes, so the app clears notifications for
  // Waiting points settled elsewhere whenever it comes on screen.
  const retract = () => void retractSettled(openWaiting).catch(() => {});
  retract();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") retract();
  });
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

/** Closes the notifications of Waiting points that are no longer open. */
async function retractSettled(openWaiting: () => Promise<{ waitingId: string }[]>): Promise<void> {
  const registration = await navigator.serviceWorker.getRegistration();
  const shown = (await registration?.getNotifications()) ?? [];
  const waiting = shown.filter((notification) => notification.tag.startsWith("waiting:"));
  if (waiting.length === 0) return;
  const open = new Set((await openWaiting()).map((point) => `waiting:${point.waitingId}`));
  for (const notification of waiting) if (!open.has(notification.tag)) notification.close();
}
