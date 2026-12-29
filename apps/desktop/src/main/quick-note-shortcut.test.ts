import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  acceleratorOf,
  desktopHandsOutShortcuts,
  keepQuickNoteShortcut,
  withWindowReady,
} from "./quick-note-shortcut.ts";

// https://electronjs.org/docs/latest/tutorial/keyboard-shortcuts#accelerators
test.each([
  ["Mod+Alt+N", "CommandOrControl+Alt+N"],
  ["Ctrl+Alt+N", "Control+Alt+N"],
  ["Alt+Shift+F9", "Alt+Shift+F9"],
])("Electron knows %s as %s", (chord, accelerator) => {
  expect(acceleratorOf(chord)).toBe(accelerator);
});

test.each([
  ["linux", { XDG_SESSION_TYPE: "wayland" }, true],
  // Also with Loom under Xwayland, where a grab holds only over X11 windows.
  ["linux", { XDG_SESSION_TYPE: "x11", WAYLAND_DISPLAY: "wayland-0" }, true],
  ["linux", { XDG_SESSION_TYPE: "x11", DISPLAY: ":0" }, false],
  ["win32", {}, false],
  ["darwin", {}, false],
] as const)("on %s with %o, the desktop hands them out: %s", (platform, env, does) => {
  expect(desktopHandsOutShortcuts(platform, env)).toBe(does);
});

let folder: string;
beforeEach(() => (folder = mkdtempSync(join(tmpdir(), "loom-shortcut-"))));
afterEach(() => rmSync(folder, { recursive: true, force: true }));

/**
 * The system as Electron shows it: `register` says false for one that another program
 * has, or that Loom has already.
 */
function system(others: string[] = []) {
  const held = new Map<string, () => void>();
  return {
    others: new Set(others),
    press: (accelerator: string) => held.get(accelerator)?.(),
    held: () => [...held.keys()],
    register(accelerator: string, pressed: () => void) {
      if (this.others.has(accelerator) || held.has(accelerator)) return false;
      held.set(accelerator, pressed);
      return true;
    },
    unregister: (accelerator: string) => void held.delete(accelerator),
    isRegistered: (accelerator: string) => held.has(accelerator),
  };
}

const onWindows = { platform: "win32", env: {} } as const;
const kept = () => join(folder, "quick-note-shortcut");
const start = (shortcuts: ReturnType<typeof system>, onPress = () => {}) =>
  keepQuickNoteShortcut(shortcuts, { file: kept(), onPress, ...onWindows });

test("it is Ctrl+Alt+N at first, and pressing it opens the box", () => {
  const shortcuts = system();
  const opened = vi.fn<() => void>();
  expect(start(shortcuts, opened).read()).toEqual({ chord: "Mod+Alt+N", state: "on" });
  shortcuts.press("CommandOrControl+Alt+N");
  expect(opened).toHaveBeenCalledOnce();
});

test("on a Mac that is the Control key too", () => {
  const shortcut = keepQuickNoteShortcut(system(), {
    file: kept(),
    onPress: () => {},
    platform: "darwin",
    env: {},
  });
  expect(shortcut.read().chord).toBe("Ctrl+Alt+N");
});

test("another one takes its place, also after Loom starts again", () => {
  const shortcuts = system();
  expect(start(shortcuts).set("Alt+Shift+Q")).toEqual({ chord: "Alt+Shift+Q", state: "on" });
  expect(shortcuts.held()).toEqual(["Alt+Shift+Q"]);
  const next = system();
  expect(start(next).read()).toEqual({ chord: "Alt+Shift+Q", state: "on" });
  expect(next.held()).toEqual(["Alt+Shift+Q"]);
});

test("one that another program has is taken, until that program lets go of it", () => {
  const shortcuts = system(["CommandOrControl+Alt+N"]);
  const shortcut = start(shortcuts);
  expect(shortcut.read()).toEqual({ chord: "Mod+Alt+N", state: "taken" });
  shortcuts.others.clear();
  expect(shortcut.read()).toEqual({ chord: "Mod+Alt+N", state: "on" });
});

test("the window is made ready once the shortcut works, also one that was taken as Loom started", () => {
  const shortcuts = system(["CommandOrControl+Alt+N", "Alt+Shift+Q"]);
  const prepare = vi.fn<() => void>();
  const shortcut = withWindowReady(start(shortcuts), prepare);
  expect(shortcut.read().state).toBe("taken");
  expect(shortcut.set("Alt+Shift+Q").state).toBe("taken");
  expect(prepare).not.toHaveBeenCalled();
  // Settings looks again, and Loom has it now.
  shortcuts.others.clear();
  expect(shortcut.read()).toEqual({ chord: "Alt+Shift+Q", state: "on" });
  expect(prepare).toHaveBeenCalledOnce();
  shortcut.set("Alt+Shift+J");
  expect(prepare).toHaveBeenCalledTimes(2);
});

test("picking one that is taken keeps it, and lets go of the one before", () => {
  const shortcuts = system(["Alt+Shift+Q"]);
  expect(start(shortcuts).set("Alt+Shift+Q")).toEqual({ chord: "Alt+Shift+Q", state: "taken" });
  expect(shortcuts.held()).toEqual([]);
  expect(readFileSync(kept(), "utf8")).toBe("Alt+Shift+Q");
});

test("where the desktop hands them out, Loom can't say that it works", () => {
  const shortcut = keepQuickNoteShortcut(system(), {
    file: kept(),
    onPress: () => {},
    platform: "linux",
    env: { XDG_SESSION_TYPE: "wayland" },
  });
  expect(shortcut.read().state).toBe("unsure");
});

test("a file that holds no shortcut counts as none", () => {
  writeFileSync(kept(), "Mod+C\n");
  expect(start(system()).read().chord).toBe("Mod+Alt+N");
});

test("one that would take a key from every program is refused", () => {
  const shortcuts = system();
  const shortcut = start(shortcuts);
  expect(() => shortcut.set("Mod+C")).toThrow("Not a shortcut");
  expect(shortcuts.held()).toEqual(["CommandOrControl+Alt+N"]);
});
