// What a board makes of its rows, as tables of input and answer.

import type { Property, RowValues, StatusPart } from "@loom/contract";
import { describe, expect, test } from "vitest";
import {
  columnName,
  columnOfNew,
  columnProperties,
  columnsFrom,
  columnsOf,
  setupInWords,
  valuesOfNewIn,
  viewTrouble,
} from "./index.ts";

const property = (
  id: string,
  type: Property["type"],
  options?: (string | [string, StatusPart])[],
  more: Partial<Property> = {},
): Property => ({
  id,
  position: 0,
  name: id[0]!.toUpperCase() + id.slice(1),
  type,
  deleted: false,
  ...(options && {
    options: options.map((each, position) => {
      const [name, part] = typeof each === "string" ? [each] : each;
      // Those marked so are deleted.
      const called = name.replace("-", "");
      return {
        id: called,
        position,
        name: called,
        ...(part ? { part } : {}),
        deleted: name.startsWith("-"),
      };
    }),
  }),
  ...more,
});
const size = property("size", "choice", ["Small", "Middling", "-Huge", "Large"]);
const status = property("status", "status", [
  ["Done", "done"],
  ["Doing", "doing"],
  ["Waiting", "todo"],
]);
const gone = property("gone", "choice", ["A"], { deleted: true });
const due = property("due", "date");
const setup = { properties: [due, size, gone, status] };

const trouble = (by: string, was: string | null = null) =>
  viewTrouble(setup, { filters: [], sorts: [], by: was }, { by });
describe("a board's columns come from", () => {
  test("a Status, or a Choice that isn't deleted", () => {
    expect(columnProperties(setup).map(({ id }) => id)).toEqual(["status", "size"]);
    expect(columnProperties({ properties: [due, gone] })).toEqual([]);
  });

  test.each<[string, string | null, object]>([
    ["what the View names", "size", { by: size }],
    ["nothing before that is said", null, { by: null, lost: null }],
    ["nothing once it was deleted, and it is still known", "gone", { by: null, lost: gone }],
    ["nothing once it is of another type", "due", { by: null, lost: due }],
    ["nothing once it left the Trash too", "other", { by: null, lost: null }],
  ])("%s", (_, by, from) => expect(columnsFrom(setup, { by })).toEqual(from));

  test("only what can make some", () => {
    expect(trouble("size")).toBeNull();
    expect(trouble("due")).toBe("A board's columns come from a Status or a Choice, not from Due.");
    expect(trouble("other")).toMatch("no such Property");
    // What stands in it already may stay.
    expect(trouble("due", "due")).toBeNull();
  });
});

const columns = (held: Record<string, RowValues>, by = size, withNone = false) =>
  columnsOf(
    Object.keys(held).map((id) => ({ id })),
    { by, valuesOf: (id) => held[id]!, withNone },
  ).map(({ id, rows }) => [id, ...rows.map((row) => row.id)].join(" "));

describe("a board has a column for each value", () => {
  test("in the person's order, a Status's part by part, and none for a deleted one", () => {
    expect(columns({})).toEqual(["Small", "Middling", "Large"]);
    expect(columns({}, status)).toEqual(["Waiting", "Doing", "Done"]);
  });
  test("with its rows as they come, and those without a value in one of their own", () => {
    const held = { a: { size: "Large" }, b: {}, c: { size: "Small" }, d: { size: "Large" } };
    expect(columns(held)).toEqual(["none b", "Small c", "Middling", "Large a d"]);
    // A value that was deleted is none.
    expect(columns({ a: { size: "Huge" } })[0]).toBe("none a");
  });
  test("but no Task is without a status, also before its values are known", () => {
    expect(columns({ a: { status: "Done" }, b: {} }, status)).toEqual([
      "Waiting b",
      "Doing",
      "Done a",
    ]);
  });
  test("and that one also while a new row is made in it", () => {
    expect(columns({}, size, true)[0]).toBe("none");
  });
  test("each with its name", () => {
    const names = columnsOf([{ id: "a" }], { by: size, valuesOf: () => ({}) });
    expect(names.map((column) => columnName(size, column))).toEqual([
      "No Size",
      "Small",
      "Middling",
      "Large",
    ]);
  });
});

describe("a new card", () => {
  test.each<[string, RowValues, Property, string]>([
    ["is where the View's filter puts it", { size: "Large" }, size, "Large"],
    ["has no value of a Choice without one", {}, size, "none"],
    ["starts under To do, as every Task", {}, status, "Waiting"],
  ])("%s", (_, values, by, column) => expect(columnOfNew(by, values)).toBe(column));

  test("holds the value of the column it is made in, whatever the filter asks for", () => {
    const values = { size: "Large", due: "2026-12-28" };
    expect(valuesOfNewIn(values, size, "Small")).toEqual({ size: "Small", due: "2026-12-28" });
    expect(valuesOfNewIn(values, size, "none")).toEqual({ size: null, due: "2026-12-28" });
  });
});

const words = (field: "layout" | "by" | "folded", to: unknown, named?: string) =>
  setupInWords({ of: "view", field, to, before: null } as never, {
    view: "Jobs",
    property: named,
    titleOf: () => "",
  });
test("what was done to a board, in words", () => {
  expect(words("layout", "board")).toBe("Made “Jobs” a board");
  expect(words("layout", "table")).toBe("Made “Jobs” a table");
  expect(words("by", "size", "Size")).toBe("“Jobs” takes its columns from Size");
  expect(words("by", null)).toBe("“Jobs” takes its columns from nothing");
  expect(words("folded", [])).toBe("Changed which columns of “Jobs” are folded");
});
