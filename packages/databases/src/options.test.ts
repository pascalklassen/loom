// The rules of a Choice's, Tags' and a Status's values, and of what a Pages
// Property may link to, as tables of input and answer.

import type { Option, Property, PropertyType, StatusPart, StoredValue } from "@loom/contract";
import { describe, expect, test } from "vitest";
import {
  fittingValue,
  heldValue,
  insteadOf,
  limitTrouble,
  optionNamed,
  optionsOf,
  optionTrouble,
  placed,
  readValue,
  sameValue,
  settled,
  settledSince,
  setupInWords,
  startOf,
  statusOf,
  valueInWords,
} from "./index.ts";

const option = (id: string, name: string, more: Partial<Option> = {}): Option => ({
  id,
  position: Number(id.replace(/\D/g, "")),
  name,
  deleted: false,
  ...more,
});
const status = (id: string, name: string, part: StatusPart, more: Partial<Option> = {}) =>
  option(id, name, { part, ...more });
const property = (type: PropertyType, more: Partial<Property> = {}): Property => ({
  id: "p",
  position: 0,
  name: "Which",
  type,
  deleted: false,
  ...more,
});

const shelf = property("choice", {
  options: [option("o2", "Read"), option("o1", "To read"), option("o3", "Lost", { deleted: true })],
});
const labels = property("tags", { options: shelf.options! });
const state = property("status", {
  options: [
    status("s1", "Done", "done"),
    status("s2", "Doing", "doing"),
    status("s3", "Blocked", "doing"),
    status("s5", "Later", "todo"),
    status("s4", "Open", "todo"),
    status("s0", "New", "todo", { deleted: true }),
  ],
});
const names = (options: readonly Option[]) => options.map(({ name }) => name);

test("values come in the person's order, a Status's by its three parts, and none that is deleted", () => {
  expect(names(optionsOf(shelf))).toEqual(["To read", "Read"]);
  expect(names(optionsOf(state))).toEqual(["Open", "Later", "Doing", "Blocked", "Done"]);
  expect(optionsOf(property("text"))).toEqual([]);
});

test.each([
  ["Bought", null],
  ["  ", null],
  ["read", "There is already a value called “Read”."],
  [" To read ", "There is already a value called “To read”."],
  // One that is deleted keeps no name from others.
  ["Lost", null],
  ["x".repeat(101), "A name has at most 100 characters."],
])("a value named %j", (name, trouble) => expect(optionTrouble(name, shelf)).toBe(trouble));

test("a value may keep its own name, in other capitals too", () => {
  expect(optionTrouble("READ", shelf, "o2")).toBeNull();
  expect(optionTrouble("done", state, "s2")).toBe("There is already a status called “Done”.");
});

const taken = (name: string) => `There is already a value called “${name}”.`;
test("two values from before their names counted as the same are each found by their own", () => {
  const streets = property("choice", {
    options: [option("o1", "Straße"), option("o2", "STRASSE")],
  });
  for (const [name, id] of [
    ["Straße", "o1"],
    ["STRASSE", "o2"],
    ["strasse", "o2"],
  ] as const) {
    expect(optionNamed(streets, name)?.id).toBe(id);
    expect(readValue(streets, name, "2026-12-28")).toEqual({ value: id });
  }
  expect(optionTrouble("STRASSE", streets, "o2")).toBeNull();
  expect(optionTrouble("strasse", streets, "o2")).toBe(taken("Straße"));
  expect(optionTrouble("Strasse", property("choice", { options: [option("o1", "Straße")] }))).toBe(
    taken("Straße"),
  );
});

test.each<[string, string | null, Record<string, number>]>([
  // In front of the first, last, and between two.
  ["s5", "s4", { s5: 3 }],
  ["s4", null, { s4: 6 }],
  ["s3", "s2", { s3: 1 }],
  // Where it is already.
  ["s4", "s5", {}],
  ["s5", null, {}],
])("%s goes before %s", (id, before, changed) =>
  expect(Object.fromEntries(placed(state, id, before))).toEqual(changed),
);

test("where no number is left between two, all of them are counted anew", () => {
  const close = property("choice", {
    options: [
      option("a", "A", { position: 1 }),
      option("b", "B", { position: 1 + Number.EPSILON }),
      option("c", "C", { position: 5 }),
    ],
  });
  const after = close.options!.map((each) => {
    const position = placed(close, "c", "b").get(each.id) ?? each.position;
    return { ...each, position };
  });
  expect(names(optionsOf({ options: after }))).toEqual(["A", "C", "B"]);
});

test.each([
  ["s1", null],
  ["s2", "s3"],
  ["s5", "s4"],
  // Also of one that is deleted already.
  ["s0", "s4"],
])("instead of the status %s its Tasks get %s", (id, instead) =>
  expect(insteadOf(state, id)).toBe(instead),
);

test("a Status starts with one for each part", () => {
  let count = 0;
  const made = startOf("status", () => String((count += 1)));
  expect(made.options).toEqual([
    { id: "1", position: 0, name: "To do", part: "todo", deleted: false },
    { id: "2", position: 1, name: "In progress", part: "doing", deleted: false },
    { id: "3", position: 2, name: "Done", part: "done", deleted: false },
  ]);
  expect(startOf("tags", String)).toEqual({ options: [] });
  expect(startOf("text", String)).toEqual({});
});

test("a Database has the Status that isn't deleted", () => {
  expect(statusOf({ properties: [property("text"), state] })).toBe(state);
  expect(statusOf({ properties: [{ ...state, deleted: true }] })).toBeUndefined();
});

const [a, b, c] = ["a", "b", "c"].map((each) => `${each}0000000-0000-4000-8000-000000000000`) as [
  string,
  string,
  string,
];
const links = property("pages");

describe("what a Property can hold", () => {
  test.each<[Property, StoredValue | null, StoredValue | null | undefined]>([
    [property("web"), "https://example.com/", "https://example.com/"],
    [property("web"), "example.com/beans", "https://example.com/beans"],
    [property("web"), "javascript:alert(1)", undefined],
    [property("web"), "", null],
    [shelf, "o1", "o1"],
    [shelf, "o3", undefined],
    [shelf, "Read", undefined],
    [shelf, ["o1"], undefined],
    [labels, ["o1", "o2", "o1"], ["o1", "o2"]],
    [labels, ["o1", "o3"], undefined],
    [labels, [], null],
    [labels, "o1", undefined],
    [state, "s2", "s2"],
    [state, null, null],
    [links, [a, b, a], [a, b]],
    [links, [], null],
    [links, a, undefined],
    [{ ...links, single: true }, [a], [a]],
    [{ ...links, single: true }, [a, b], undefined],
  ])("%o holds %j as %j", (of, value, kept) => expect(fittingValue(of, value)).toEqual(kept));

  test.each<[string[], string[], string[] | undefined]>([
    [
      [a, b, c],
      [a, c],
      [a, c],
    ],
    [
      [a, b, c],
      [a, b, c],
      [a, b, c],
    ],
    [[a, b], [a, c], undefined],
    [[a], [a, b], undefined],
  ])("one that takes a single link by now holds %j, and then %j as %j", (held, value, kept) =>
    expect(fittingValue({ ...links, single: true }, value, held)).toEqual(kept),
  );
});

test.each<[Property, StoredValue | null, StoredValue | null]>([
  // What a row holds once its Property was changed under it. A Task always has a status.
  [shelf, "o1", "o1"],
  [shelf, "o3", null],
  [labels, ["o3", "o2"], ["o2"]],
  [labels, ["o3"], null],
  [state, null, "s4"],
  [state, "s0", "s4"],
  [state, "gone", "s4"],
  [state, "s1", "s1"],
  [links, [a], [a]],
  [property("text"), null, null],
])("%o settles %j as %j", (of, value, then) => expect(settled(of, value)).toEqual(then));

test.each<[Property, (StoredValue | null)[], StoredValue | null]>([
  // What a row held since it was given a value, that one first: "o3" and "gone" were deleted.
  [shelf, ["o1", null], "o1"],
  [shelf, ["o3", null], null],
  [labels, [["o1", "o2"], ["o2"], null], ["o1", "o2"]],
  [labels, [["o1", "o3"], ["o3"]], ["o1"]],
  [shelf, ["To read", "o1"], "o1"],
  [state, ["s1", "s4"], "s1"],
  [state, ["gone", "s1", "s4"], "s1"],
  [state, ["gone", "s0"], "s4"],
  [state, [null, "s1"], "s1"],
  [state, [null], "s4"],
])("%o with %j since holds %j", (of, held, then) => expect(settledSince(of, held)).toEqual(then));

test.each<[StoredValue | null, StoredValue | null, boolean]>([
  [["a", "b"], ["a", "b"], true],
  [["a", "b"], ["b", "a"], false],
  [["a"], "a", false],
  [null, null, true],
  [5, 5, true],
])("%j and %j are the same: %s", (one, other, same) => expect(sameValue(one, other)).toBe(same));

test("what a row shows leaves out what was deleted, and has Tags in the person's order", () => {
  expect(heldValue(labels, ["o2", "o3", "o1"])).toEqual(["o1", "o2"]);
  expect(heldValue(shelf, "o3")).toBeNull();
  expect(heldValue(links, [b, a])).toEqual([b, a]);
  expect(heldValue(property("number"), 5)).toBe(5);
});

describe("a limit has to fit the links that are there", () => {
  const homes: Record<string, string | null> = { [a]: "tasks", [b]: null };
  const about = { title: "Tasks", homeOf: (id: string) => homes[id] };
  test.each<[{ linksTo?: string; single?: boolean }, string[][], string | null]>([
    [{ linksTo: "tasks" }, [[a], []], null],
    // One that is deleted is in nobody's way.
    [{ linksTo: "tasks" }, [[a, c]], null],
    [{ linksTo: "tasks" }, [[a, b]], "Couldn't limit it to Tasks: 1 row links to other Pages."],
    [{ linksTo: "tasks" }, [[b], [b]], "Couldn't limit it to Tasks: 2 rows link to other Pages."],
    [{ single: true }, [[a], [b]], null],
    [{ single: true }, [[a, b]], "Couldn't limit it to one Page: 1 row links to several."],
    [
      { single: true },
      [
        [a, b],
        [b, a],
      ],
      "Couldn't limit it to one Page: 2 rows link to several.",
    ],
    [{}, [[a, b]], null],
  ])("%o with %j", (limit, held, trouble) =>
    expect(limitTrouble(limit, held, about)).toBe(trouble),
  );
});

test.each<[Parameters<typeof setupInWords>[0], string]>([
  [{ of: "property", field: "there", to: shelf, before: null }, "Added Which"],
  [{ of: "property", field: "there", to: null, before: shelf }, "Deleted Which"],
  [{ of: "property", field: "name", to: "Where", before: "Which" }, "Renamed Which to Where"],
  [{ of: "property", field: "linksTo", to: "tasks", before: null }, "Which links only to Tasks"],
  [{ of: "property", field: "linksTo", to: null, before: "tasks" }, "Which links to any Page"],
  [{ of: "property", field: "single", to: true, before: false }, "Which links to one Page"],
  [{ of: "property", field: "single", to: false, before: true }, "Which can link to several Pages"],
  [
    { of: "option", field: "there", to: option("o9", "Bought"), before: null },
    "Added Bought to Which",
  ],
  [
    { of: "option", field: "there", to: null, before: option("o9", "Bought") },
    "Deleted Bought from Which",
  ],
  [{ of: "option", field: "name", to: "Got", before: "Bought" }, "Renamed Bought to Got in Which"],
  [{ of: "option", field: "part", to: "done", before: "todo" }, "Moved Bought to Done in Which"],
  [{ of: "option", field: "position", to: 1, before: 2 }, "Put the values of Which in order"],
  [
    { of: "property", field: "type", to: { type: "number" }, before: { type: "text" } },
    "Changed Which to Number",
  ],
  [{ of: "property", field: "deleted", to: true, before: false }, "Deleted Which"],
  [{ of: "property", field: "deleted", to: false, before: true }, "Restored Which"],
  [{ of: "property", field: "look", to: "euro", before: null }, "Changed how Which looks"],
  [{ of: "property", field: "decimals", to: null, before: 2 }, "Changed how Which looks"],
  [
    {
      of: "property",
      field: "there",
      to: { ...property("text"), name: "Which (Text)", deleted: true },
      before: null,
    },
    "Kept the old values in the Trash, as Which (Text)",
  ],
])("%o is told as %s", (edit, words) =>
  expect(setupInWords(edit, { property: "Which", option: "Bought", titleOf: () => "Tasks" })).toBe(
    words,
  ),
);

describe("a value of the person's own", () => {
  const commas = property("tags", {
    options: [option("o1", "Beans"), option("o2", "Peas"), option("o3", "Salt, fine")],
  });
  test.each<[Property, string, StoredValue]>([
    [shelf, "to READ", "o1"],
    [state, "Doing", "s2"],
    [commas, "peas, Beans", ["o2", "o1"]],
    [commas, "Salt, fine", ["o3"]],
  ])("%o is read from %j", (of, words, value) =>
    expect(readValue(of, words, "2026-12-28")).toEqual({ value }),
  );
  test.each<[Property, string, string]>([
    [shelf, "Lost", "There is no such value."],
    [commas, "Beans, Corn", "There is no such value."],
    [state, "Later on", "There is no such status."],
    [links, "Harbour", "This isn't a Page."],
  ])("%o isn't read from %j", (of, words, trouble) =>
    expect(readValue(of, words, "2026-12-28")).toEqual({ trouble }),
  );
  test.each<[Property, StoredValue, string]>([
    [shelf, "o1", "To read"],
    [shelf, "o3", ""],
    [commas, ["o2", "o1"], "Beans, Peas"],
    [state, "s1", "Done"],
    [links, [a, c], `Page ${a}`],
  ])("%o %j is shown as %j", (of, value, words) =>
    expect(valueInWords(of, value, { titleOf: (id) => (id === c ? "" : `Page ${id}`) })).toBe(
      words,
    ),
  );
});
