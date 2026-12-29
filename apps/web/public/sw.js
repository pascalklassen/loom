// Loom's service worker. It handles push and notification clicks only. It has
// no fetch handler and caches nothing, so a tab never runs a stale bundle. The page behind
// the Quick note's icon has a worker of its own, which keeps that page alone
// (src/quick-note/phone/worker.js).
//
// Each push is a PushMessage from @loom/contract: { title, body, tag, path,
// open }. `open` lists the Waiting points still open; notifications for any
// others are closed here, since Loom sends no silent pushes to retract them.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  const message = event.data?.json() ?? {};
  const open = new Set(message.open ?? []);
  event.waitUntil(
    (async () => {
      for (const shown of await self.registration.getNotifications()) {
        if (shown.tag.startsWith("waiting:") && !open.has(shown.tag)) shown.close();
      }
      await self.registration.showNotification(message.title ?? "Loom", {
        body: message.body,
        tag: message.tag,
        icon: "/icons/icon-192.png",
        data: { path: message.path ?? "/needs-you" },
      });
    })(),
  );
});

/** The Quick note's page on a phone shows nothing else of Loom. */
const isLoom = ({ url }) => {
  const { origin, pathname } = new URL(url);
  return origin === self.location.origin && !pathname.startsWith("/quick-note/");
};

// A click opens what the notification is about: in a Loom window that is
// already open, through the app's router, or else in a new one.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = event.notification.data?.path ?? "/needs-you";
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = windows.find(isLoom);
      if (open) {
        await open.focus();
        // A Client's postMessage has no target origin; this one is Loom's own.
        // oxlint-disable-next-line unicorn/require-post-message-target-origin
        open.postMessage({ type: "open", path });
        return;
      }
      await self.clients.openWindow(path);
    })(),
  );
});
