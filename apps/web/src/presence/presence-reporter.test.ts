// @vitest-environment happy-dom
// The presence reporter (plan step 6.8): what a client tells the server, and
// when. The server's side is apps/server/src/notifications/presence.test.ts.

import type { PresenceReport } from "@loom/contract";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { startPresenceReporter, type SystemPresence } from "./presence-reporter.ts";

let sent: PresenceReport[];
let stop: () => void;
let visibility: DocumentVisibilityState;
let shown: string[];
let showingListener: () => void;
let reconnect: () => void;

/** Lets the reporter's async send settle. */
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  sent = [];
  shown = [];
  visibility = "visible";
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
});
afterEach(() => {
  stop();
  vi.useRealTimers();
});

function start(system?: { read(): Promise<SystemPresence>; onChange(l: () => void): () => void }) {
  stop = startPresenceReporter({
    send: async (report) => void sent.push(report),
    onReconnect: (listener) => {
      reconnect = listener;
      return () => {};
    },
    showing: {
      current: () => shown,
      subscribe: (listener) => {
        showingListener = listener;
        return () => {};
      },
    },
    ...(system ? { system } : {}),
  });
}

test("it reports at once, then every 30 seconds with the time since the last input", async () => {
  start();
  await settle();
  expect(sent).toEqual([{ visible: true, idleMs: 0, locked: false, showing: [] }]);
  await vi.advanceTimersByTimeAsync(30_000);
  await vi.advanceTimersByTimeAsync(30_000);
  expect(sent.map((report) => report.idleMs)).toEqual([0, 30_000, 60_000]);
});

test("the first input after a quiet spell reports at once; input in a busy spell waits", async () => {
  start();
  await settle();
  await vi.advanceTimersByTimeAsync(45_000);
  window.dispatchEvent(new KeyboardEvent("keydown"));
  await settle();
  expect(sent.at(-1)?.idleMs).toBe(0);
  const count = sent.length;
  await vi.advanceTimersByTimeAsync(5_000);
  window.dispatchEvent(new PointerEvent("pointerdown"));
  await settle();
  expect(sent).toHaveLength(count);
});

test("going off screen reports at once and stops the heartbeat; coming back resumes it", async () => {
  start();
  await settle();
  visibility = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  await settle();
  expect(sent.at(-1)?.visible).toBe(false);
  const count = sent.length;
  await vi.advanceTimersByTimeAsync(120_000);
  expect(sent).toHaveLength(count);

  visibility = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
  await settle();
  expect(sent.at(-1)).toMatchObject({ visible: true, idleMs: 0 });
  await vi.advanceTimersByTimeAsync(30_000);
  expect(sent).toHaveLength(count + 2);
});

test("what it shows, and a reconnect, each report at once", async () => {
  start();
  await settle();
  shown = ["11111111-1111-4111-8111-111111111111"];
  showingListener();
  await settle();
  expect(sent.at(-1)?.showing).toEqual(shown);
  reconnect();
  await settle();
  expect(sent).toHaveLength(3);
});

test("the desktop window reports the computer's idle time and lock", async () => {
  let system: SystemPresence = { idleMs: 90_000, locked: false };
  let changed: (() => void) | undefined;
  start({
    read: async () => system,
    onChange: (listener) => {
      changed = listener;
      return () => {};
    },
  });
  // The page counts as just used when it starts, more recently than the
  // computer's 90 s: the shorter idle time counts.
  await settle();
  expect(sent.at(-1)).toMatchObject({ idleMs: 0, locked: false });
  await vi.advanceTimersByTimeAsync(30_000);
  system = { idleMs: 2_000, locked: false };
  await vi.advanceTimersByTimeAsync(30_000);
  expect(sent.at(-1)).toMatchObject({ idleMs: 2_000 });

  system = { idleMs: 2_500, locked: true };
  changed?.();
  await settle();
  expect(sent.at(-1)).toMatchObject({ locked: true });
});

test("where the system can't tell its idle time, the window counts its own input", async () => {
  start({ read: async () => ({ idleMs: null, locked: false }), onChange: () => () => {} });
  await settle();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(sent.at(-1)).toMatchObject({ idleMs: 60_000 });
  window.dispatchEvent(new KeyboardEvent("keydown"));
  await settle();
  expect(sent.at(-1)).toMatchObject({ idleMs: 0 });
});
