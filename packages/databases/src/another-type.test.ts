// A Property that becomes another type: what it is set up with then, what its
// rows hold, and which of their values don't fit, as tables of input and answer.
// Today is Monday, 28 December 2026.

import type { Option, Property, PropertyKind, PropertyType, StoredValue } from "@loom/contract";
import { describe, expect, test } from "vitest";
import {
  anotherType,
  converted,
  fitOf,
  heldNow,
  kindTrouble,
  optionsOf,
  refitted,
  valueInWords,
} from "./index.ts";

const today = "2026-12-28";
const property = (type: PropertyType, more: Partial<Property> = {}): Property => ({
  id: "p",
  position: 0,
  name: "Length",
  type,
  deleted: false,
  ...more,
});
const option = (id: string, name: string, more: Partial<Option> = {}): Option => ({
  id,
  position: Number(id.replace(/\D/g, "")),
  name,
  deleted: false,
  ...more,
});
const shelf = property("choice", {
  options: [option("o1", "To read"), option("o2", "1965"), option("o3", "Lost", { deleted: true })],
});
const labels = property("tags", { options: [option("t1", "Peas"), option("t2", "Beans")] });
const state = property("status", {
  options: [
    option("s1", "Open", { part: "todo" }),
    option("s2", "Doing", { part: "doing" }),
    option("s3", "Read", { part: "done" }),
  ],
});

/** What it becomes, with new ids counted from "new1". */
const becomes = (from: Property, type: PropertyType, held: readonly StoredValue[] = []) => {
  let count = 0;
  return anotherType(from, type, held, () => `new${(count += 1)}`);
};
/** What a value becomes, in words; null for one that is empty then, undefined where it doesn't fit. */
function inWords(from: Property, type: PropertyType, value: StoredValue) {
  const to = becomes(from, type, [value]);
  const now = converted(from, to, value, today);
  return now === undefined || now === null ? now : valueInWords(to, now, { whole: true });
}

describe("a value as another type", () => {
  test.each<[Property | PropertyType, StoredValue, PropertyType, string | null | undefined]>([
    ["text", "1,200.5", "number", "1,200.5"],
    ["text", "about 300", "number", undefined],
    ["text", "5 Jan", "date", "5 Jan 2027"],
    ["text", "soon", "date", undefined],
    ["text", "yes", "checkbox", "Yes"],
    ["text", "No", "checkbox", null],
    ["text", "maybe", "checkbox", undefined],
    ["text", "example.com/beans", "web", "example.com/beans"],
    ["text", "beans", "web", undefined],
    ["text", "Peas, Beans", "tags", "Peas, Beans"],
    ["text", "x".repeat(101), "choice", undefined],
    ["number", 1200.5, "text", "1,200.5"],
    [property("number", { look: "percent" }), 0.155, "text", "15.5%"],
    // What it shows is rounded; what it holds isn't.
    [property("number", { look: "euro", decimals: 0 }), 6.55, "text", "€6.55"],
    ["number", 1965, "choice", "1,965"],
    ["number", 1, "checkbox", "Yes"],
    ["number", 0, "checkbox", null],
    ["number", 7, "checkbox", undefined],
    // 5.1 is no 5 January.
    ["number", 5.1, "date", undefined],
    ["checkbox", true, "text", "Yes"],
    ["checkbox", true, "number", "1"],
    ["checkbox", true, "date", undefined],
    ["date", "2027-01-05", "text", "5 Jan 2027"],
    ["date", "2027-01-05", "number", undefined],
    ["date", "2027-01-05", "choice", "5 Jan 2027"],
    // Whole, with what it doesn't show.
    ["web", "https://www.example.com/beans/", "text", "https://www.example.com/beans/"],
    [shelf, "o1", "text", "To read"],
    [shelf, "o1", "number", undefined],
    [shelf, "o2", "number", "1,965"],
    [shelf, "o1", "tags", "To read"],
    [shelf, "o1", "status", "To read"],
    [labels, ["t1", "t2"], "text", "Peas, Beans"],
    [labels, ["t2"], "choice", "Beans"],
    [labels, ["t1", "t2"], "choice", undefined],
    [labels, ["t1", "t2"], "status", undefined],
    [state, "s2", "choice", "Doing"],
    [state, "s2", "checkbox", undefined],
  ])("%j: %j as %s", (from, value, type, words) =>
    expect(inWords(typeof from === "string" ? property(from) : from, type, value)).toBe(words),
  );
});

const names = (kind: PropertyKind) => optionsOf(kind).map(({ name }) => name);

test("Text becomes a Choice with one value for each different text", () => {
  const held = ["Small", "Large", "small", "Small", "x".repeat(200)];
  const choice = becomes(property("text"), "choice", held);
  expect(names(choice)).toEqual(["Small", "Large"]);
  expect(held.map((each) => converted(property("text"), choice, each, today))).toEqual([
    "new1",
    "new2",
    "new1",
    "new1",
    undefined,
  ]);
});

test("a Choice becomes a Status with all its values under To do, and one for each other part", () => {
  const status = becomes(shelf, "status", ["o1"]);
  expect(optionsOf(status).map(({ id, name, part }) => [id, name, part])).toEqual([
    ["o1", "To read", "todo"],
    ["o2", "1965", "todo"],
    ["new1", "In progress", "doing"],
    ["new2", "Done", "done"],
  ]);
  // What was deleted can still be named.
  expect(status.options).toContainEqual({ ...shelf.options![2]!, part: "todo" });
});

test("without any values a Status starts as a new one does", () => {
  expect(names(becomes(property("text"), "status"))).toEqual(["To do", "In progress", "Done"]);
});

test("a name that a part's own first value has already gets a number", () => {
  const status = becomes(property("text"), "status", ["Done"]);
  expect(optionsOf(status).map(({ name, part }) => [name, part])).toEqual([
    ["Done", "todo"],
    ["In progress", "doing"],
    ["Done 2", "done"],
  ]);
});

test("one that has no values any more still knows those it had, and takes them again by name", () => {
  const text = becomes(shelf, "text", ["o1"]);
  expect(names(text)).toEqual([]);
  expect(text.options!.map(({ name, deleted }) => [name, deleted])).toEqual([
    ["To read", true],
    ["1965", true],
    ["Lost", true],
  ]);
  const again = becomes({ ...shelf, ...text }, "choice", ["to read", "Bought"]);
  expect(optionsOf(again).map(({ id, name }) => [id, name])).toEqual([
    ["o1", "To read"],
    ["new1", "Bought"],
  ]);
});

test("what only the old type was set up with goes", () => {
  const price = property("number", { look: "euro", decimals: 2 });
  expect(becomes(price, "text")).toEqual({ type: "text" });
});

test("a Choice whose values are all needed at once has no more than there may be", () => {
  const held = Array.from({ length: 1001 }, (_, index) => `Book ${index}`);
  const choice = becomes(property("text"), "choice", held);
  expect(names(choice)).toHaveLength(1000);
  expect(fitOf(property("text"), choice, held, today)).toEqual({
    values: 1001,
    misfits: 1,
    examples: ["Book 1000"],
  });
});

test("how many values don't fit, with the first two that differ", () => {
  const held = ["300", "about 300", "412", "about 300", "none", "long"];
  expect(fitOf(property("text"), { type: "number" }, held, today)).toEqual({
    values: 6,
    misfits: 4,
    examples: ["about 300", "none"],
  });
  expect(fitOf(shelf, { type: "number" }, ["o1", "o2"], today)).toEqual({
    values: 2,
    misfits: 1,
    examples: ["To read"],
  });
});

test("an old setup is asked the same: its values by name, and none that it hadn't", () => {
  const before: PropertyKind = { type: "choice", options: [option("o1", "Small")] };
  const now = property("text");
  expect(converted(now, before, "small", today)).toBe("o1");
  expect(converted(now, before, "Large", today)).toBeUndefined();
});

const status = property("status");
test.each<[Property, PropertyType, string | null]>([
  [property("text"), "number", null],
  [property("text"), "pages", "Only for a new Property"],
  [property("pages"), "text", "Only for a new Property"],
  [property("pages"), "pages", null],
  [property("text"), "status", "State is one already"],
  [status, "status", null],
])("%j to %s: %s", (from, to, why) =>
  expect(kindTrouble(from, to, [from, { ...status, id: "s", name: "State" }])).toBe(
    from === status ? null : why,
  ),
);

test.each<[string, Property, StoredValue | null, StoredValue | null]>([
  ["a text that is a number", property("number"), "12", 12],
  ["a number", property("text"), 1200, "1,200"],
  ["a text that is none", property("number"), "about 300", null],
  ["what fits", property("text"), "12", "12"],
  ["a value of a Choice that is a Text now", { ...shelf, type: "text" }, "o1", "To read"],
  [
    "Tags of a Property that is a Text now",
    { ...labels, type: "text" },
    ["t1", "t2"],
    "Peas, Beans",
  ],
  ["a name of a Property that is a Choice now", shelf, "to read", "o1"],
  ["a name that a Choice hasn't", shelf, "Bought", null],
  ["a deleted value of a Choice", shelf, "o3", null],
  ["nothing, for a Task", state, null, "s1"],
])("a row that was away held %s", (_, now, value, holds) =>
  expect(refitted(now, value, today)).toEqual(holds),
);

test.each<[string, Property, (StoredValue | null)[], StoredValue | null]>([
  ["a text that another type had left out", property("text"), ["about 300", null], "about 300"],
  ["a text that is still left out", property("number"), ["about 300", null], null],
  ["what it became, over what it was", property("text"), ["1 Jan", "1 Jan 2027"], "1 Jan 2027"],
  ["a value that is back, over none", shelf, ["o1", null], "o1"],
  ["a deleted value of what is a Text now", { ...shelf, type: "text" }, ["o3", null], null],
  ["a name of what is a Choice now", shelf, ["to read"], "o1"],
  ["nothing, where only a Task's first status was", shelf, [null, "o1", null], null],
  ["a status that is back", state, ["s2", "s1"], "s2"],
  ["nothing, for a Task", state, [null], "s1"],
])("a row holds %s", (_, now, held, holds) => expect(heldNow(now, held, today)).toEqual(holds));
