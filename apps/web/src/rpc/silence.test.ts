// @vitest-environment happy-dom
// When a connection counts as gone though nobody closed it: what a page sees on a
// network that drops what is sent, on one that is off, and behind a slow one.

import { afterEach, beforeEach, expect, test, vi } from "vitest";

/** A socket whose other end is the test. As in a browser, `close` waits for the other end to agree. */
class FakeSocket extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static all: FakeSocket[] = [];
  readyState = 0;
  binaryType = "blob";
  constructor(readonly url: string) {
    super();
    FakeSocket.all.push(this);
  }
  open() {
    this.readyState = 1;
    this.dispatchEvent(new Event("open"));
  }
  says(data = "something") {
    this.dispatchEvent(new MessageEvent("message", { data }));
  }
  close() {
    this.readyState = 2;
  }
  goodbye() {
    this.readyState = 3;
    this.dispatchEvent(new CloseEvent("close"));
  }
  send() {}
}

let asked: number;
let heard: string[];
let close: () => void;
let isOpen: () => boolean;
/** Whether the server answers when asked. */
let answers: boolean;

const now = () => FakeSocket.all.at(-1)!;
const online = () => window.dispatchEvent(new Event("online"));
const seconds = (count: number) => vi.advanceTimersByTime(count * 1000);

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", FakeSocket);
  FakeSocket.all = [];
  asked = 0;
  heard = [];
  answers = true;
  const { ReconnectingSocket } = await import("./reconnecting-socket.ts");
  const { followConnection, useConnection } = await import("./connection.ts");
  const { noticeSilence } = await import("./silence.ts");
  const socket = new ReconnectingSocket("ws://loom.invalid/ws");
  followConnection(socket);
  noticeSilence(socket, () => {
    asked += 1;
    if (answers) now().says("answer");
  });
  socket.addEventListener("message", (event) => heard.push((event as MessageEvent).data));
  close = () => socket.close();
  isOpen = () => useConnection.getState().open;
  now().open();
});
afterEach(() => {
  // A test's own socket hears nothing more, and opens none.
  close();
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("a quiet connection that answers stays, however long nothing happens", () => {
  seconds(60 * 60);
  expect(FakeSocket.all).toHaveLength(1);
  expect(isOpen()).toBe(true);
  expect(asked).toBeGreaterThan(100);
});

test("one that no longer answers is gone within half a minute, and a new one takes its place", () => {
  seconds(5);
  answers = false;
  seconds(27);
  const [old, next] = FakeSocket.all;
  expect(isOpen()).toBe(false);
  expect(next).toBeDefined();
  answers = true;
  next!.open();
  expect(isOpen()).toBe(true);
  // The browser gives up on the old one much later, which is no news.
  old!.says("late");
  old!.goodbye();
  expect(isOpen()).toBe(true);
  expect(heard).not.toContain("late");
  seconds(60);
  expect(FakeSocket.all).toHaveLength(2);
});

test("while Claude writes nothing is asked, and it doesn't count as silence", () => {
  answers = false;
  for (let second = 0; second < 300; second += 5) {
    seconds(5);
    now().says("a few words");
  }
  expect(asked).toBe(0);
  expect(FakeSocket.all).toHaveLength(1);
});

test("a throttled tab, whose timers come up to a minute late, keeps its connection", () => {
  const { setTimeout: exact } = globalThis;
  vi.stubGlobal("setTimeout", (run: () => void, ms: number) =>
    exact(run, Math.ceil(ms / 60_000) * 60_000),
  );
  now().says();
  seconds(60 * 60);
  expect(asked).toBeGreaterThan(20);
  expect(FakeSocket.all).toHaveLength(1);
});

test("offline is believed at once, and tried again", () => {
  window.dispatchEvent(new Event("offline"));
  expect(isOpen()).toBe(false);
  seconds(1);
  expect(FakeSocket.all).toHaveLength(2);
  // Off a second time while it waits to try again: nothing more to give up.
  now().goodbye();
  window.dispatchEvent(new Event("offline"));
  seconds(1);
  expect(FakeSocket.all).toHaveLength(3);
});

test("an answer behind a long message gets more time each time, so a slow connection gets there", () => {
  // The first thing the server says takes 40 seconds to arrive.
  answers = false;
  for (let tries = 0; tries < 10; tries += 1) {
    const socket = now();
    seconds(40);
    if (now() === socket) break;
    now().open();
  }
  now().says("a long chat");
  expect(FakeSocket.all.length).toBeLessThan(5);
  expect(heard).toContain("a long chat");
});

test("a new one that hangs while it connects is given up too, and another tried", () => {
  now().goodbye();
  seconds(1);
  const hanging = now();
  seconds(12);
  expect(now()).not.toBe(hanging);
  // It gets there after all: too late, its place is taken.
  hanging.open();
  expect(isOpen()).toBe(false);
  now().open();
  expect(isOpen()).toBe(true);
  seconds(60);
  expect(isOpen()).toBe(true);
  expect(FakeSocket.all).toHaveLength(3);
});

test("back online, a new one is tried at once, whatever the last try is at", () => {
  now().goodbye();
  online();
  expect(FakeSocket.all).toHaveLength(2);
  // This one was sent into the dead network.
  online();
  expect(FakeSocket.all).toHaveLength(3);
  now().open();
  expect(isOpen()).toBe(true);
  // One that is open is left alone, and no earlier wait opens another.
  online();
  seconds(60);
  expect(FakeSocket.all).toHaveLength(3);
});
