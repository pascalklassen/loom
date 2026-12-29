// public/sw.js: it listens for push and notification clicks, and never for
// fetch, so it caches nothing. Run against a stand-in `self`.

import { expect, test, vi } from "vitest";
import source from "../../public/sw.js?raw";
type Listener = (event: Record<string, unknown>) => void;
interface WindowClient {
  url: string;
  focus: () => Promise<void>;
  postMessage: (message: unknown) => void;
}

interface Shown {
  tag: string;
  close: () => void;
}

function load(windows: { url: string }[] = [], shown: Shown[] = []) {
  const listeners = new Map<string, Listener>();
  const self = {
    location: { origin: "https://loom.example.ts.net" },
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    skipWaiting: vi.fn<() => void>(),
    registration: {
      showNotification: vi.fn<(title: string, options: object) => Promise<void>>(async () => {}),
      getNotifications: vi.fn<() => Promise<Shown[]>>(async () => shown),
    },
    clients: {
      claim: vi.fn<() => Promise<void>>(async () => {}),
      matchAll: vi.fn<() => Promise<WindowClient[]>>(async () =>
        windows.map((client) => ({
          ...client,
          focus: vi.fn<() => Promise<void>>(async () => {}),
          postMessage: vi.fn<(message: unknown) => void>(),
        })),
      ),
      openWindow: vi.fn<(path: string) => Promise<null>>(async () => null),
    },
  };
  // The worker's own global scope, as a browser gives it.
  new Function("self", source)(self);
  /** Fires `type` and waits for what it handed to waitUntil. */
  const fire = async (type: string, event: Record<string, unknown>) => {
    let work: Promise<unknown> = Promise.resolve();
    listeners.get(type)?.({ ...event, waitUntil: (promise: Promise<unknown>) => (work = promise) });
    await work;
  };
  return { self, listeners, fire };
}

test("it handles install, activate, push and notification clicks, and never fetch", () => {
  expect([...load().listeners.keys()].toSorted()).toEqual([
    "activate",
    "install",
    "notificationclick",
    "push",
  ]);
});

test("a push shows its notification under its tag, remembering where it leads", async () => {
  const { self, fire } = load();
  const message = { title: "shop needs you", body: "Write: notes.txt", tag: "w1", path: "/x" };
  await fire("push", { data: { json: () => message } });
  expect(self.registration.showNotification).toHaveBeenCalledWith("shop needs you", {
    body: "Write: notes.txt",
    tag: "w1",
    icon: "/icons/icon-192.png",
    data: { path: "/x" },
  });
});

test("a click opens its place in a Loom window that is open, or in a new one", async () => {
  const open = load([{ url: "https://loom.example.ts.net/projects" }]);
  const notification = { close: vi.fn<() => void>(), data: { path: "/needs-you" } };
  await open.fire("notificationclick", { notification });
  expect(notification.close).toHaveBeenCalled();
  const [client] = await open.self.clients.matchAll.mock.results[0]!.value;
  expect(client.focus).toHaveBeenCalled();
  expect(client.postMessage).toHaveBeenCalledWith({ type: "open", path: "/needs-you" });
  expect(open.self.clients.openWindow).not.toHaveBeenCalled();

  const closed = load([{ url: "https://elsewhere.example/" }]);
  await closed.fire("notificationclick", { notification });
  expect(closed.self.clients.openWindow).toHaveBeenCalledWith("/needs-you");

  // The Quick note's page has none of Loom's places.
  const noting = load([{ url: "https://loom.example.ts.net/quick-note/" }]);
  await noting.fire("notificationclick", { notification });
  expect(noting.self.clients.openWindow).toHaveBeenCalledWith("/needs-you");
});

test("a push closes the notifications of Waiting points no longer open", async () => {
  const shown = ["waiting:w1", "waiting:w2", "test"].map((tag) => ({
    tag,
    close: vi.fn<() => void>(),
  }));
  const { fire } = load([], shown);
  const message = {
    title: "t",
    body: "b",
    tag: "waiting:w3",
    path: "/",
    open: ["waiting:w2", "waiting:w3"],
  };
  await fire("push", { data: { json: () => message } });
  expect(shown.map((notification) => notification.close.mock.calls.length)).toEqual([1, 0, 0]);
});
