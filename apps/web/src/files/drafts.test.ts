// @vitest-environment happy-dom
// Drafts of two windows of one browser: they share what is kept in its storage,
// and each hears of the other's writes a moment later (the `storage` event, which
// a browser sends to every window but the one that wrote).

import { afterEach, beforeEach, expect, test, vi } from "vitest";

const app = "w/src/app.ts";
const notes = "w/notes.md";

/** What the windows listen with, to close them after a test. */
const listeners: EventListener[] = [];

/** A window: the modules, loaded for themselves. */
async function openWindow() {
  vi.resetModules();
  const listen = vi.spyOn(window, "addEventListener");
  const { useDrafts } = await import("./drafts.ts");
  const { toast } = await import("@loom/ui/components/sonner");
  for (const [type, listener] of listen.mock.calls) {
    if (type === "storage") listeners.push(listener as EventListener);
  }
  listen.mockRestore();
  return {
    type: (key: string, content: string, base = "disk") =>
      useDrafts.getState().edit(key, content, base),
    save: (key: string, hash: string) =>
      useDrafts.getState().saved(key, useDrafts.getState().drafts[key]!.content, hash),
    drop: (key: string) => useDrafts.getState().drop(key),
    draft: (key: string) => useDrafts.getState().drafts[key],
    told: () => toast.getToasts().map((each) => ("title" in each ? each.title : "")),
  };
}

/** The windows hear of what was written. */
const heard = () => window.dispatchEvent(new StorageEvent("storage", { key: "loom.drafts" }));

/** From now on the storage has no room for more than `length` letters. */
function roomFor(length: number) {
  const storage = localStorage;
  vi.stubGlobal("localStorage", {
    getItem: (name: string) => storage.getItem(name),
    setItem: (name: string, value: string) => {
      if (value.length > length) throw new DOMException("Full", "QuotaExceededError");
      storage.setItem(name, value);
    },
  });
}

beforeEach(async () => {
  localStorage.clear();
  (await import("@loom/ui/components/sonner")).toast.dismiss();
});
afterEach(() => {
  vi.unstubAllGlobals();
  for (const listener of listeners.splice(0)) window.removeEventListener("storage", listener);
});

test("a window that hasn't heard of the other's Draft leaves it alone", async () => {
  const one = await openWindow();
  const two = await openWindow();
  one.type(app, "from one");
  two.type(notes, "from two");
  const reopened = await openWindow();
  expect(reopened.draft(app)?.content).toBe("from one");
  expect(reopened.draft(notes)?.content).toBe("from two");
});

test("nor does saving or dropping its own bring back or take away another", async () => {
  const one = await openWindow();
  one.type(app, "from one");
  const two = await openWindow();
  two.type(notes, "from two");
  one.save(app, "saved");
  expect((await openWindow()).draft(notes)?.content).toBe("from two");
  two.drop(notes);
  expect((await openWindow()).draft(app)).toBeUndefined();
});

test("a Draft shows in the other window, which goes on from it", async () => {
  const one = await openWindow();
  const two = await openWindow();
  one.type(app, "one");
  heard();
  expect(two.draft(app)).toEqual({ content: "one", base: "disk" });
  two.type(app, "one and two");
  heard();
  expect(one.draft(app)?.content).toBe("one and two");
  one.save(app, "saved");
  heard();
  expect(two.draft(app)).toBeUndefined();
  expect(two.told()).toEqual([]);
});

test("typed in both at once, the first stays and the second hears so", async () => {
  const one = await openWindow();
  const two = await openWindow();
  one.type(app, "a long paragraph from one");
  two.type(app, "x");
  expect(two.draft(app)?.content).toBe("a long paragraph from one");
  expect(two.told()).toEqual(["src/app.ts was edited in another window"]);
});

test("typed on while the other saves, the Draft stays, and starts from the file before", async () => {
  const one = await openWindow();
  one.type(app, "one");
  const two = await openWindow();
  one.save(app, "saved");
  two.type(app, "one and two", "saved");
  // Another base than the file's now: "Changed on disk" asks which to keep.
  expect(two.draft(app)).toEqual({ content: "one and two", base: "disk" });
});

const long = "a long text ".repeat(50);
const noRoom = "Your Drafts no longer fit in the browser's storage";

test("a Draft the storage has no room for stays in its window, which says so once", async () => {
  const one = await openWindow();
  const two = await openWindow();
  roomFor(300);
  one.type(app, long);
  one.type(app, `${long}!`);
  expect(one.told()).toEqual([noRoom]);
  two.type(notes, "from two");
  heard();
  expect(one.draft(app)?.content).toBe(`${long}!`);
  expect(one.draft(notes)?.content).toBe("from two");
  // Typing on and saving another file take nothing away either.
  one.save(notes, "saved");
  expect(one.draft(app)?.content).toBe(`${long}!`);
  expect(one.draft(notes)).toBeUndefined();
  expect(one.told()).toEqual([noRoom]);
});

test("it is kept as soon as there is room again", async () => {
  const two = await openWindow();
  two.type(notes, "n".repeat(700));
  const one = await openWindow();
  roomFor(1000);
  one.type(app, long);
  expect((await openWindow()).draft(app)).toBeUndefined();
  two.drop(notes);
  heard();
  const reopened = await openWindow();
  expect(reopened.draft(app)?.content).toBe(long);
  expect(reopened.draft(notes)).toBeUndefined();
});

test("another window's text for the same file stays beside the one there was no room for", async () => {
  const one = await openWindow();
  const two = await openWindow();
  roomFor(300);
  one.type(app, long);
  two.type(app, "from two");
  heard();
  vi.unstubAllGlobals();
  // There is room now: neither window writes over the other.
  one.type(notes, "more from one");
  heard();
  expect(one.draft(app)?.content).toBe(long);
  expect(two.draft(app)?.content).toBe("from two");
  two.type(app, "more from two");
  heard();
  // Done with the one, the other shows.
  one.drop(app);
  expect(one.draft(app)?.content).toBe("more from two");
});
