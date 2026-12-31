// Every rule the Notifier follows, against a stand-in push service: real
// encrypted pushes, decrypted as a phone would. Presence, Sessions and Devices are stand-ins the test moves by hand.

import type { PushSubscription, Session, WaitingPoint } from "@loom/contract";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { startPushService, type PushService, type Subscriber } from "../testing/push-service.ts";
import { Notifier } from "./notifier.ts";
import { generateVapidKeys, sendPush } from "./web-push.ts";

let service: PushService;
beforeAll(async () => {
  service = await startPushService();
});
afterAll(async () => {
  await service?.close();
});

const vapid = generateVapidKeys().keys;
const ids = {
  shop: "11111111-1111-4111-8111-111111111111",
  blog: "22222222-2222-4222-8222-222222222222",
  across: "33333333-3333-4333-8333-333333333333",
};

function session(id: string, title: string, workspaceId?: string): Session {
  return {
    id,
    projectId: "p1",
    kind: "chat",
    ...(workspaceId ? { workspaceId } : {}),
    title,
    agent: "fake",
    state: "needs-you",
    permissionMode: "ask",
    toolSet: "everything",
    lastTurn: null,
    createdAt: 0,
    updatedAt: 0,
  };
}

const approval = (id: string, title = "Write: notes.txt"): WaitingPoint => ({
  kind: "approval",
  id,
  toolName: "Write",
  title,
  input: {},
  options: [{ id: "allow", label: "Allow", intent: "allow_once" }],
});

/** The world the Notifier sees, moved by the test. */
function world() {
  const sessions = new Map<string, Session>([
    [ids.shop, session(ids.shop, "approve the write")],
    [ids.blog, session(ids.blog, "ask which colour", "t1")],
    [ids.across, { ...session(ids.across, "ask where it goes"), projectId: null }],
  ]);
  let open: { sessionId: string; point: WaitingPoint }[] = [];
  const waitingListeners = new Set<(sessionId: string, point: WaitingPoint) => void>();
  const presenceListeners = new Set<(present: boolean) => void>();
  const showing = new Map<string, Set<string>>();
  const subscriptions = new Map<string, PushSubscription>();
  const presence = { present: false };
  const log: string[] = [];
  let counter = 0;
  const unique = () => `${(counter += 1)}-${Math.random().toString(36).slice(2)}`;

  const notifier = new Notifier({
    say: (write) => write(),
    sessions: {
      get: (id) => sessions.get(id),
      onWaitingOpened: (listener) => {
        waitingListeners.add(listener);
        return () => waitingListeners.delete(listener);
      },
      openWaitingPoints: () => open,
    },
    projects: { get: () => ({ name: "shop" }) },
    presence: {
      get present() {
        return presence.present;
      },
      showing: (id) => showing.get(id) ?? new Set(),
      onChange: (listener) => {
        presenceListeners.add(listener);
        return () => presenceListeners.delete(listener);
      },
    },
    devices: {
      pushTargets: () => [...subscriptions].map(([id, subscription]) => ({ id, subscription })),
      pushSubscription: (id) => subscriptions.get(id) ?? null,
      setPush: (id) => subscriptions.delete(id),
    },
    send: (subscription, payload) =>
      sendPush(subscription, payload, {
        keys: vapid,
        subject: "mailto:loom@localhost",
        ttlSeconds: 300,
        urgency: "high",
      }),
    log: (line) => log.push(line),
  });

  return {
    notifier,
    log,
    subscriptions,
    /** A Device with push on; its pushes are decrypted with its own keys. */
    device(
      name: string,
    ): Subscriber & { name: string; pushes: () => ReturnType<Subscriber["decrypt"]>[] } {
      const endpointName = `${name}-${unique()}`;
      const subscriber = service.subscriber(endpointName);
      subscriptions.set(name, subscriber.subscription);
      return {
        ...subscriber,
        name: endpointName,
        pushes: () =>
          service.received.filter((push) => push.to === endpointName).map(subscriber.decrypt),
      };
    },
    async openPoint(sessionId: string, point: WaitingPoint) {
      open = [{ sessionId, point }, ...open];
      for (const listener of waitingListeners) listener(sessionId, point);
      await notifier.settled();
    },
    closePoint(id: string) {
      open = open.filter(({ point }) => point.id !== id);
    },
    async setPresent(present: boolean) {
      presence.present = present;
      for (const listener of presenceListeners) listener(present);
      await notifier.settled();
    },
    show(deviceName: string, sessionId: string) {
      showing.set(deviceName, new Set([sessionId]));
    },
  };
}

let w: ReturnType<typeof world>;
beforeEach(() => {
  // Only the clock: the stand-in push service needs real sockets and timers.
  vi.useFakeTimers({ toFake: ["Date"] });
  w = world();
});
afterEach(() => {
  w.notifier.close();
  vi.useRealTimers();
});

test("a new Waiting point is pushed to every Device with push on, while the owner is away", async () => {
  const phone = w.device("phone");
  const tablet = w.device("tablet");
  await w.openPoint(ids.shop, approval("w1"));
  for (const device of [phone, tablet]) {
    expect(device.pushes()).toEqual([
      {
        title: "shop: approve the write",
        body: "Write: notes.txt",
        tag: "waiting:w1",
        path: `/projects/p1/chats/${ids.shop}`,
        open: ["waiting:w1"],
      },
    ]);
  }
});

test("one of a chat across all Projects says so, and leads to the chat", async () => {
  const phone = w.device("phone");
  await w.openPoint(ids.across, approval("w1"));
  expect(phone.pushes()).toMatchObject([
    { title: "All Projects: ask where it goes", path: `/chats/${ids.across}` },
  ]);
});

test("while the owner is present nothing is pushed", async () => {
  const phone = w.device("phone");
  await w.setPresent(true);
  await w.openPoint(ids.shop, approval("w1"));
  expect(phone.pushes()).toEqual([]);
});

test("turning away pushes the Waiting points still open, oldest first, and only those", async () => {
  const phone = w.device("phone");
  await w.setPresent(true);
  await w.openPoint(ids.shop, approval("w1", "Write: a.txt"));
  await w.openPoint(ids.blog, approval("w2", "Write: b.txt"));
  await w.openPoint(ids.shop, approval("w3", "Write: c.txt"));
  w.closePoint("w3");
  vi.advanceTimersByTime(5_000);
  await w.setPresent(false);
  expect(phone.pushes().map((push) => push.body)).toEqual(["Write: a.txt", "Write: b.txt"]);
  // A workspace's Session opens in its workspace.
  expect(phone.pushes()[1]?.path).toBe(`/projects/p1/workspaces/t1/chats/${ids.blog}`);
});

test("each Device gets a Waiting point once, however often the owner comes and goes", async () => {
  const phone = w.device("phone");
  await w.openPoint(ids.shop, approval("w1"));
  await w.setPresent(true);
  vi.advanceTimersByTime(60_000);
  await w.setPresent(false);
  expect(phone.pushes()).toHaveLength(1);
});

test("a Device showing the Session gets no push for it; the others do", async () => {
  const phone = w.device("phone");
  const tablet = w.device("tablet");
  w.show("tablet", ids.shop);
  await w.openPoint(ids.shop, approval("w1"));
  expect(phone.pushes()).toHaveLength(1);
  expect(tablet.pushes()).toEqual([]);
});

test("a burst from one Session makes one push in 5 seconds; the rest wait for the next turn away", async () => {
  const phone = w.device("phone");
  await w.openPoint(ids.shop, approval("w1", "Write: a.txt"));
  vi.advanceTimersByTime(4_999);
  await w.openPoint(ids.shop, approval("w2", "Write: b.txt"));
  // Another Session isn't held back.
  await w.openPoint(ids.blog, approval("w3", "Write: c.txt"));
  expect(phone.pushes().map((push) => push.body)).toEqual(["Write: a.txt", "Write: c.txt"]);

  vi.advanceTimersByTime(1);
  await w.setPresent(true);
  await w.setPresent(false);
  expect(phone.pushes().map((push) => push.body)).toEqual([
    "Write: a.txt",
    "Write: c.txt",
    "Write: b.txt",
  ]);
});

test("each push names the Waiting points still open, newest first, at most 20", async () => {
  const phone = w.device("phone");
  await w.setPresent(true);
  for (let index = 0; index < 25; index += 1) await w.openPoint(ids.blog, approval(`old${index}`));
  w.closePoint("old24");
  await w.setPresent(false);
  const last = phone.pushes().at(-1)!;
  expect(last.open).toHaveLength(20);
  expect(last.open[0]).toBe("waiting:old23");
  expect(last.open).not.toContain("waiting:old24");
});

test("a subscription the push service no longer knows turns push off, logged without content", async () => {
  const phone = w.device("phone");
  const gone = w.device("gone");
  service.answer(gone.name, 410);
  const busy = w.device("busy");
  service.answer(busy.name, 429);
  await w.openPoint(ids.shop, approval("w1", "Write: secret-plan.txt"));
  expect(phone.pushes()).toHaveLength(1);
  expect(w.subscriptions.has("gone")).toBe(false);
  expect(w.subscriptions.has("busy")).toBe(true);
  // Sent side by side, so in either order.
  expect(w.log.toSorted()).toEqual([
    "[push] device busy: refused (429)",
    "[push] device gone: subscription gone (410); push turned off",
  ]);
  expect(w.log.join("\n")).not.toMatch(/secret-plan|approve the write/);
});

test("titles and bodies are shortened to 80 and 180 characters on one line", async () => {
  const phone = w.device("phone");
  await w.openPoint(ids.shop, approval("w1", `Bash: ${"echo hello\n".repeat(40)}`));
  const [push] = phone.pushes();
  expect(push!.body).toHaveLength(180);
  expect(push!.body.endsWith("…")).toBe(true);
  expect(push!.body).not.toContain("\n");
});

test("a test push goes out whatever the presence, and says whether it arrived", async () => {
  const phone = w.device("phone");
  await w.setPresent(true);
  expect(await w.notifier.test("phone")).toBe(true);
  expect(phone.pushes()).toEqual([
    {
      title: "Loom",
      body: "Notifications from Loom reach this device.",
      tag: "test",
      path: "/settings",
      open: [],
    },
  ]);
  expect(await w.notifier.test("nobody")).toBe(false);
});

test("a reminder reaches every Device, also while the person is here, and the log has none of it", async () => {
  await w.setPresent(true);
  const [phone, tablet] = [w.device("phone"), w.device("tablet")];
  service.answer(tablet!.name, 500);
  const message = {
    title: "Tomorrow: Return the books",
    body: "Loans",
    tag: "remind:due:2027-01-11",
    path: "/pages/books",
  };
  w.notifier.remind("due:2027-01-11", message, 3600);
  await w.notifier.settled();
  expect(phone.pushes()).toEqual([{ ...message, open: [] }]);
  expect(tablet.pushes()).toHaveLength(1);
  expect(w.log).toEqual([expect.stringContaining("refused (500)")]);
  expect(w.log.join()).not.toMatch(/books|loans/i);
});
