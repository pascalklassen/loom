// What Quick note asks for, and how what was typed is read, as tables of input and answer.

import type { Property } from "@loom/contract";
import { describe, expect, test } from "vitest";
import { quickEntryOf, quickStart, readQuickValue } from "./quick-entry.ts";
import { newView } from "./views.ts";

const today = "2026-12-30";
const property = (id: string, type: Property["type"], more: Partial<Property> = {}): Property => ({
  id,
  position: 0,
  name: id,
  type,
  deleted: false,
  ...more,
});
const [north, south] = ["North", "South"].map((name, position) => ({
  id: name.toLowerCase(),
  name,
  position,
  deleted: false,
})) as [NonNullable<Property["options"]>[number], NonNullable<Property["options"]>[number]];

const site = property("site", "web");
const size = property("size", "number");
const sown = property("sown", "date");
const bed = property("bed", "choice", { options: [north, { ...south, deleted: true }] });
const seen = property("seen", "checkbox");
const tags = property("tags", "tags", { options: [] });
const all = [site, size, sown, bed, seen, tags];
const ids = (properties: readonly Property[]) => properties.map(({ id }) => id);
const first = newView({ name: "Table", shown: ids(all) }, 0, "first");
const setup = { properties: all, views: [first] };

describe("it asks for", () => {
  test.each<[string, Parameters<typeof quickEntryOf>[0], Property[]]>([
    ["the first three of the first View that can be filled in", setup, [size, sown, bed]],
    [
      "those in the View's own order",
      {
        ...setup,
        views: [
          newView({ name: "Other", shown: ["size"] }, 1, "other"),
          { ...first, shown: ["seen", "tags", "sown"] },
        ],
      },
      [seen, sown],
    ],
    ["the ones that were picked", { ...setup, quickEntry: ["seen", "size"] }, [seen, size]],
    ["the title alone", { ...setup, quickEntry: [] }, []],
    [
      "none that is deleted, unknown or of another type by now",
      {
        ...setup,
        properties: [{ ...size, deleted: true }, sown, site],
        quickEntry: ["size", "gone", "site", "sown"],
      },
      [sown],
    ],
    ["nothing where there is nothing", { properties: [], views: [first] }, []],
  ])("%s", (_, of, asked) => {
    expect(ids(quickEntryOf(of))).toEqual(ids(asked));
  });
});

test("a Date starts with today, and nothing else with anything", () => {
  expect(all.map((each) => quickStart(each, today))).toEqual(["", "", today, "", "", ""]);
});

describe("a number", () => {
  test.each<[string, number | null, Partial<Property>?]>([
    ["12,50", 12.5],
    ["12.50", 12.5],
    ["0,125", 0.125],
    ["1,200", 1200],
    ["1.234,56", 1234.56],
    ["1,234.56", 1234.56],
    ["1 234,5", 1234.5],
    [" -3 ", -3],
    ["-0,5", -0.5],
    ["4,20 €", 4.2],
    ["15", 0.15, { look: "percent" }],
    ["15,5 %", 0.155],
    ["", null],
  ])("“%s” is %s", (words, value, more = {}) => {
    expect(readQuickValue({ ...size, ...more }, { words }, today)).toEqual({ value });
  });
});

test.each<[string, Property, { words: string; option?: string }, object]>([
  ["a day as the picker gives it", sown, { words: "2027-01-05" }, { value: "2027-01-05" }],
  ["a tick", seen, { words: "Yes" }, { value: true }],
  [
    "what was picked, though it is renamed",
    bed,
    { words: "Up", option: "north" },
    { value: "north" },
  ],
  ["one that is gone, by its name", bed, { words: "north", option: "gone" }, { value: "north" }],
  [
    "one that is gone",
    bed,
    { words: "South", option: "south" },
    { trouble: "There is no such value." },
  ],
  ["words for a number", size, { words: "tall" }, { trouble: "This isn't a number." }],
  [
    "a type that isn't asked for",
    site,
    { words: "a.example" },
    { trouble: "Quick note can't fill this in any more." },
  ],
])("reads %s", (_, of, given, read) => {
  expect(readQuickValue(of, given, today)).toEqual(read);
});
