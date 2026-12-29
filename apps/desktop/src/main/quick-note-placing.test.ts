import { expect, test } from "vitest";
import { boundsOn, leave, moveTo, windowKind } from "./quick-note-placing.ts";

test("it stands in the middle of its screen, nearer to the top", () => {
  const screen = { x: 0, y: 0, width: 1920, height: 1040 };
  expect(boundsOn(screen, 1)).toEqual({ x: 700, y: 208, width: 520, height: 420 });
});

test("a screen to the left has coordinates below zero", () => {
  const screen = { x: -1280, y: -200, width: 1280, height: 1000 };
  expect(boundsOn(screen, 1)).toEqual({ x: -900, y: 0, width: 520, height: 420 });
});

test("with Loom's text made larger the window is too, as far as the screen goes", () => {
  const screen = { x: 0, y: 25, width: 1000, height: 700 };
  expect(boundsOn(screen, 1.5)).toEqual({ x: 110, y: 95, width: 780, height: 630 });
  expect(boundsOn(screen, 3)).toEqual({ x: 0, y: 25, width: 1000, height: 700 });
});

test("one that comes out in another size on the way to its screen is put right", () => {
  const wanted = { x: 1600, y: 0, width: 520, height: 420 };
  const set: unknown[] = [];
  const window = {
    // Half as large again, as the first time after a screen of another scale.
    getBounds: () => (set.length === 1 ? { ...wanted, width: 780, height: 630 } : wanted),
    setBounds: (bounds: object) => void set.push(bounds),
  };
  moveTo(window, wanted);
  expect(set).toEqual([wanted, wanted]);
  set.length = 0;
  moveTo({ ...window, getBounds: () => wanted }, wanted);
  expect(set).toEqual([wanted]);
});

/** A window that writes down what is done to it. */
function windowWith({ visible = true, focused = true }) {
  const done: string[] = [];
  return {
    done,
    isVisible: () => visible,
    isFocused: () => focused,
    blur: () => void done.push("blur"),
    hide: () => void done.push("hide"),
  };
}

test.each([
  // Windows gives a window that only hides no successor (HWNDMessageHandler::Hide).
  ["win32", ["blur", "hide"]],
  ["darwin", ["hide"]],
  ["linux", ["hide"]],
] as const)("on %s it closes by %o", (platform, done) => {
  const window = windowWith({});
  leave(window, platform);
  expect(window.done).toEqual(done);
});

test("one that saved while the person is elsewhere takes them nowhere", () => {
  const window = windowWith({ focused: false });
  leave(window, "win32");
  expect(window.done).toEqual(["hide"]);
  const gone = windowWith({ visible: false });
  leave(gone, "win32");
  expect(gone.done).toEqual([]);
});

test("on a Mac it is a panel, so that Loom's other window stays where it is", () => {
  expect(windowKind("darwin")).toEqual({ type: "panel" });
  expect(windowKind("win32")).toEqual({ skipTaskbar: true });
  expect(windowKind("linux")).toEqual({});
});
