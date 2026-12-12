// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { actions } from "./actions.ts";
import { shortcutTable } from "./keyboard-router.ts";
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
