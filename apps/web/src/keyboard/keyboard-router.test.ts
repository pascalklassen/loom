import { expect, test } from "vitest";
import { actions } from "./actions.ts";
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
