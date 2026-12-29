// The service worker of the Quick note's page (quick-note/index.html), which keeps that page
// on the phone, so that it opens while the computer is asleep. The build puts the list of
// its files before this code (vite.quick-note.config.ts), as `kept`: a `version`, and
// `files`, the hash of each by its address.
//
// It answers for exactly those, and only to this page: a tab of Loom has the worker of
// public/sw.js, which answers for nothing. Everything else goes to Loom, or fails.
//
// Another Loom has another list, so another worker. That one takes the page over only
// whole: each file has to be the one its build made, or it isn't installed and the page
// from before stays. It waits until no page of the old one is open, or until that page says
// that it may take over (new-page.ts), so that no page ever loads one part of each.

/* global kept */

const cacheNames = "loom-quick-note-";
const cacheName = cacheNames + kept.version;

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      // All of them are here, and the right ones, before any is kept.
      const files = await Promise.all(
        Object.entries(kept.files).map(async ([path, integrity]) => {
          const file = await fetch(path, { integrity, cache: "reload", redirect: "error" });
          if (!file.ok) throw new Error(`${path}: ${file.status}`);
          return [path, file];
        }),
      );
      try {
        const cache = await caches.open(cacheName);
        await Promise.all(files.map(([path, file]) => cache.put(path, file)));
      } catch (error) {
        await caches.delete(cacheName);
        throw error;
      }
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith(cacheNames) && name !== cacheName) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "take over") event.waitUntil(self.skipWaiting());
});

self.addEventListener("fetch", (event) => {
  const { method, url } = event.request;
  const { origin, pathname } = new URL(url);
  if (method !== "GET" || origin !== self.location.origin) return;
  if (!Object.hasOwn(kept.files, pathname)) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(cacheName);
      return (await cache.match(pathname)) ?? fetch(event.request);
    })(),
  );
});
