// Loom's service worker (plan step 6.7, docs/decisions/loopback-security.md).
// It handles push and notification clicks only. It has no fetch handler and
// caches nothing, so a tab never runs a stale bundle.
//
// Each push (plan step 6.9, docs/decisions/notifications.md) is a PushMessage
// from @loom/contract: { title, body, tag, path, open }. `open` lists the
// Waiting points still open; notifications for any others are closed here,
// since Loom sends no silent pushes to retract them.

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

// A click opens what the notification is about: in a Loom window that is
// already open, through the app's router, or else in a new one.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = event.notification.data?.path ?? "/needs-you";
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = windows.find((client) => new URL(client.url).origin === self.location.origin);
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
