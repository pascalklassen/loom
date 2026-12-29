// @vitest-environment happy-dom
// Drafts of two windows of one browser: they share what is kept in its storage,
// and each hears of the other's writes a moment later (the `storage` event, which
// a browser sends to every window but the one that wrote).

import { beforeEach, expect, test, vi } from "vitest";

const app = "w/src/app.ts";
const notes = "w/notes.md";

/** A window: the modules, loaded for themselves. */
async function openWindow() {
  vi.resetModules();
  const { useDrafts } = await import("./drafts.ts");
  const { toast } = await import("@loom/ui/components/sonner");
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

beforeEach(() => localStorage.clear());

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
