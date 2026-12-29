// @vitest-environment happy-dom
import type { DockviewApi } from "dockview-react";
import { beforeEach, describe, expect, test } from "vitest";
import { useDockApi } from "../workbench/dock-api.ts";
import { type ActionContext, actions, reservedChords } from "./actions.ts";
import { keepsChordsAttribute } from "./chords.ts";
import { installKeyboardRouter, shortcutTable } from "./keyboard-router.ts";
import type { Platform } from "./platform.ts";

test("action ids are unique", () => {
  const ids = actions.map((action) => action.id);
  expect(new Set(ids).size).toBe(ids.length);
});

test.each<Platform>(["mac", "windows", "linux"])(
  "no two actions share a chord on %s",
  (platform) => {
    const chords = actions.flatMap((action) => action.shortcuts[platform]);
    expect(chords.toSorted()).toEqual([...new Set(chords)].toSorted());
  },
);

test("an override replaces an action's defaults and takes its chord from another action", () => {
  const table = shortcutTable("windows", { "go.settings": ["Mod+K"] });
  expect(table.get("Mod+K")?.id).toBe("go.settings");
  // Settings no longer answers to its default, and the palette lost Mod+K.
  expect(table.get("Mod+Comma")).toBeUndefined();
  expect([...table.values()].some((action) => action.id === "palette.toggle")).toBe(false);
});

test("an empty override leaves an action without a shortcut", () => {
  const table = shortcutTable("mac", { "palette.toggle": [] });
  expect(table.get("Mod+K")).toBeUndefined();
  expect(table.get("Mod+Comma")?.id).toBe("go.settings");
});

// Relay's shortcut table: these chords are the defaults, and win over anything
// that had them before.
const relay: Record<string, string> = {
  "Mod+K": "palette.toggle",
  "Alt+E": "view.files",
  "Alt+G": "view.changes",
  "Alt+A": "view.threads",
  "Alt+BracketLeft": "tab.previous",
  "Alt+BracketRight": "tab.next",
  "Alt+W": "tab.close",
  "Alt+Backslash": "tab.splitRight",
  "Alt+Shift+Backslash": "tab.splitDown",
  "Alt+F": "view.focusGroup",
  Escape: "view.leaveFocus",
  "Mod+S": "file.save",
};

test.each<Platform>(["mac", "windows", "linux"])(
  "Relay's chords are the defaults on %s",
  (platform) => {
    const table = shortcutTable(platform);
    for (const [chord, id] of Object.entries(relay))
      expect([chord, table.get(chord)?.id]).toEqual([chord, id]);
  },
);

test("Alt+N and Alt+P stay free for Note and Preview", () => {
  for (const platform of ["mac", "windows", "linux"] as const) {
    const table = shortcutTable(platform);
    for (const chord of reservedChords) expect(table.get(chord)).toBeUndefined();
  }
  expect(reservedChords).toEqual(["Alt+N", "Alt+P"]);
});

test("moving focus between groups and moving a tab to another group have keys", () => {
  const table = shortcutTable("windows");
  expect(table.get("Alt+Period")?.id).toBe("group.next");
  expect(table.get("Alt+Comma")?.id).toBe("group.previous");
  expect(table.get("Alt+Shift+Period")?.id).toBe("tab.toNextGroup");
  expect(table.get("Alt+Shift+Comma")?.id).toBe("tab.toPreviousGroup");
  expect(table.get("Alt+Shift+BracketLeft")?.id).toBe("tab.moveLeft");
  expect(table.get("Alt+Shift+BracketRight")?.id).toBe("tab.moveRight");
});

/** Esc, as a key press on `target`. */
const pressEscape = (target: EventTarget) =>
  target.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "Escape",
      code: "Escape",
      bubbles: true,
      cancelable: true,
    }),
  );

test("an element keeps the chords it names", () => {
  const text = document.createElement("div");
  text.setAttribute(keepsChordsAttribute, "Mod+K");
  document.body.append(text);
  const press = (key: string, code: string) => {
    const event = new KeyboardEvent("keydown", {
      key,
      code,
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    text.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const uninstall = installKeyboardRouter({} as ActionContext, "windows");
  expect(press("k", "KeyK")).toBe(false);
  text.removeAttribute(keepsChordsAttribute);
  expect(press("k", "KeyK")).toBe(true);
  uninstall();
  text.remove();
});

describe("Option with a letter", () => {
  const field = document.createElement("textarea");
  /** Whether the key went to an action: Search opens on it, by the person's own shortcut. */
  function goes(
    platform: Platform,
    target: HTMLElement,
    press: KeyboardEventInit,
    chord: string,
  ): boolean {
    document.body.append(field);
    const overrides = { "palette.toggle": [chord] };
    const uninstall = installKeyboardRouter({} as ActionContext, platform, () => overrides);
    const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...press });
    target.dispatchEvent(event);
    uninstall();
    field.remove();
    return event.defaultPrevented;
  }
  const accent = { key: "Dead", code: "KeyE", altKey: true };
  const quote = { key: "“", code: "BracketLeft", altKey: true };

  test("writes in a text field on a Mac, also where the person bound it", () => {
    expect(goes("mac", field, accent, "Alt+E")).toBe(false);
    expect(goes("mac", field, quote, "Alt+BracketLeft")).toBe(false);
    expect(goes("mac", document.body, accent, "Alt+E")).toBe(true);
  });

  test("is a shortcut there with another key, or with Cmd or Control", () => {
    const up = { key: "ArrowUp", code: "ArrowUp", altKey: true };
    expect(goes("mac", field, up, "Alt+ArrowUp")).toBe(true);
    expect(goes("mac", field, { ...accent, metaKey: true }, "Mod+Alt+E")).toBe(true);
    expect(goes("mac", field, { ...accent, ctrlKey: true }, "Ctrl+Alt+E")).toBe(true);
  });

  test.each<Platform>(["windows", "linux"])("is a shortcut everywhere on %s", (platform) => {
    const alt = { key: "e", code: "KeyE", altKey: true };
    expect(goes(platform, field, alt, "Alt+E")).toBe(true);
    // AltGr arrives as Ctrl and Alt.
    const altGr = { key: "€", code: "KeyE", altKey: true, ctrlKey: true };
    expect(goes(platform, field, altGr, "Mod+Alt+E")).toBe(true);
  });
});

describe("Esc leaves focus", () => {
  // The workbench in focus mode, as far as the action sees it.
  let left = 0;
  beforeEach(() => {
    left = 0;
    const api = { hasMaximizedGroup: () => true, exitMaximizedGroup: () => (left += 1) };
    useDockApi.setState({ api: api as unknown as DockviewApi });
    return () => useDockApi.setState({ api: null });
  });

  test("when nothing on the page took the key", () => {
    const uninstall = installKeyboardRouter({} as ActionContext, "windows");
    pressEscape(document.body);
    uninstall();
    expect(left).toBe(1);
  });

  test("from an editor that had no use for it", () => {
    const editor = document.createElement("textarea");
    document.body.append(editor);
    const uninstall = installKeyboardRouter({} as ActionContext, "windows");
    pressEscape(editor);
    uninstall();
    editor.remove();
    expect(left).toBe(1);
  });

  test("not when a dialog or a menu closed on it first", () => {
    const menu = document.createElement("div");
    document.body.append(menu);
    menu.addEventListener("keydown", (event) => event.preventDefault());
    const uninstall = installKeyboardRouter({} as ActionContext, "windows");
    pressEscape(menu);
    uninstall();
    menu.remove();
    expect(left).toBe(0);
  });
});
