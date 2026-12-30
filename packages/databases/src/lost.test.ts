// What a View loses with a Property, a value or a type.

import type { DatabaseSetup, Property, ViewSettings } from "@loom/contract";
import { describe, expect, test } from "vitest";
import { lostFrom, plainView, viewsThatLost } from "./index.ts";

const property = (id: string, type: Property["type"], more: Partial<Property> = {}): Property => ({
  id,
  position: 0,
  name: id[0]!.toUpperCase() + id.slice(1),
  type,
  deleted: false,
  ...more,
});
const option = (id: string, deleted = false) => ({
  id,
  position: 0,
  name: id[0]!.toUpperCase() + id.slice(1),
  deleted,
});
const wood = (more: Partial<Property> = {}) =>
  property("wood", "choice", { options: [option("oak"), option("ash")], ...more });
const setup = (...properties: Property[]): DatabaseSetup => ({
  properties,
  views: [],
});
const before = setup(wood(), property("due", "date"), property("hours", "number"));
const without = (gone: string) =>
  setup(...before.properties.map((each) => (each.id === gone ? { ...each, deleted: true } : each)));
const lost = (view: Partial<ViewSettings>, after: DatabaseSetup) =>
  lostFrom({ ...plainView, shown: [], ...view }, { before, after });

const viewNamed = (id: string, more: Partial<ViewSettings> = {}) => ({
  ...plainView,
  shown: [],
  id,
  position: 0,
  name: id,
  ...more,
});

describe("what a View goes by no longer", () => {
  const oak = { property: "wood", test: "is", value: "oak" } as const;
  test.each<[string, Partial<ViewSettings>, DatabaseSetup, string[]]>([
    [
      "a filter by a deleted Property",
      { filters: [oak] },
      without("wood"),
      ["is no longer filtered by “Wood is Oak”"],
    ],
    [
      "a filter by a deleted value",
      { filters: [oak] },
      setup(wood({ options: [option("oak", true), option("ash")] })),
      ["is no longer filtered by “Wood is Oak”"],
    ],
    [
      "a filter that the Property's new type can't have",
      { filters: [{ property: "due", test: "before-today" }] },
      setup(wood(), property("due", "text")),
      ["is no longer filtered by “Due is before today”"],
    ],
    [
      "its sorting",
      { sorts: [{ property: "due", down: false }] },
      without("due"),
      ["is no longer sorted by Due"],
    ],
    [
      "a colour",
      { colours: [{ ...oak, colour: "red" }] },
      without("wood"),
      ["no longer has the colour red for “Wood is Oak”"],
    ],
    [
      "its days",
      { layout: "calendar", on: "due" },
      without("due"),
      ["has no days from Due any more"],
    ],
    [
      "a board's columns",
      { layout: "board", by: "wood" },
      without("wood"),
      ["has no columns from Wood any more"],
    ],
    ["nothing with a Property it only shows", { shown: ["hours", "wood"] }, without("hours"), []],
    ["nothing it had lost before", { filters: [{ ...oak, value: "elm" }] }, without("wood"), []],
  ])("%s", (_, view, after, told) => {
    expect(lost(view, after)).toEqual(told);
  });
});

test("of a Database's Views only those that lost something are told, and none that is gone", () => {
  const byDue = { sorts: [{ property: "due", down: false }] };
  const was = {
    ...before,
    views: [viewNamed("all"), viewNamed("next", byDue), viewNamed("gone", byDue)],
  };
  const now = { ...without("due"), views: was.views.slice(0, 2) };
  expect(viewsThatLost(was, now)).toEqual([{ name: "next", lost: ["is no longer sorted by Due"] }]);
});
