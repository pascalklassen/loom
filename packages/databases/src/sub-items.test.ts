// Which row stands under which, as tables of input and answer.

import type { Property, RowValues } from "@loom/contract";
import { describe, expect, test } from "vitest";
import {
  isUnder,
  nested,
  parentProperties,
  plainView,
  rowsAsDrawn,
  underOf,
  viewTrouble,
} from "./index.ts";

const property = (id: string, more: Partial<Property> = {}): Property => ({
  id,
  position: 0,
  name: id,
  type: "pages",
  deleted: false,
  ...more,
});
const limited = { linksTo: "here", single: true };
const setup = {
  properties: [
    property("parent", limited),
    property("elsewhere", { linksTo: "there", single: true }),
    property("several", { linksTo: "here" }),
    property("gone", { ...limited, deleted: true }),
    property("text", { type: "text" }),
  ],
};

const by = (under: string, layout: "table" | "list" | "board" = "table") =>
  underOf(setup, { layout, under })?.id;
const trouble = (under: string) => viewTrouble(setup, plainView, { under });

describe("what says under which row another one stands", () => {
  test("is a Property that links to one row of the same Database", () => {
    expect(parentProperties(setup, "here").map(({ id }) => id)).toEqual(["parent"]);
  });

  test("counts in a table and a list alone, and as long as it is there", () => {
    expect(by("parent")).toBe("parent");
    expect(by("parent", "list")).toBe("parent");
    expect(by("parent", "board")).toBeUndefined();
    expect(by("gone")).toBeUndefined();
    expect(by("never")).toBeUndefined();
  });

  test("can be set to no other", () => {
    expect(trouble("parent")).toBeNull();
    expect(trouble("several")).toMatch(/several/);
    expect(trouble("text")).toMatch(/text/);
  });
});

/** "a, b<a, c<b": the rows in their order, each with the one it links to. */
const drawn = (given: string, folded = "") => {
  const pairs = given.split(", ").map((each) => [each[0]!, each[2] ?? null] as const);
  const over = new Map(pairs);
  return nested(
    pairs.map(([id]) => ({ id })),
    { parentOf: (id) => over.get(id) ?? null, isFolded: (id) => folded.includes(id) },
  )
    .map(
      ({ row, depth, holds, isFolded }) =>
        `${"-".repeat(depth)}${row.id}${holds || ""}${isFolded ? "+" : ""}`,
    )
    .join(" ");
};

const valuesOf = (id: string): RowValues => (id === "b" ? { parent: ["a"] } : {});

describe("rows under each other", () => {
  test.each([
    ["stand as they come, where none links to another", "b, a, c", "b a c"],
    ["follow their row in their own order", "d<a, a, c<a, b", "a2 -d -c b"],
    ["go on as deep as they are", "a, c<b, b<a", "a1 -b1 --c"],
    ["stand by themselves where their row isn't among them", "a, b<x", "a b"],
    ["leave none out that go in a circle: those come last", "a, c<b, b<c, d<d", "a d c1 -b"],
  ])("%s", (_what, given, is) => {
    expect(drawn(given)).toBe(is);
  });

  test("don't show under a folded one, however deep they stand", () => {
    expect(drawn("a, b<a, c<b, d", "a")).toBe("a1+ d");
    // One without any has nothing to fold.
    expect(drawn("a, b<a, c<b, d", "bd")).toBe("a1 -b1+ d");
  });

  test("may stand thousands deep", () => {
    const rows = Array.from({ length: 20_000 }, (_, at) => ({ id: String(at) }));
    const deep = nested(rows, { parentOf: (id) => (id === "0" ? null : String(Number(id) - 1)) });
    expect(deep.at(-1)?.depth).toBe(19_999);
  });

  test("tell which one is above another", () => {
    const over = new Map([
      ["c", "b"],
      ["b", "a"],
      ["x", "y"],
      ["y", "x"],
    ]);
    const parentOf = (id: string) => over.get(id) ?? null;
    expect(isUnder("c", "a", parentOf)).toBe(true);
    expect(isUnder("a", "c", parentOf)).toBe(false);
    expect(isUnder("x", "a", parentOf)).toBe(false);
  });

  test("are written in that order in an export too", () => {
    const rows = ["c", "b", "a"].map((id) => ({ id }));
    const view = { ...plainView, under: "parent" };
    expect(rowsAsDrawn(rows, { setup, view, valuesOf }).map(({ id }) => id)).toEqual([
      "c",
      "a",
      "b",
    ]);
  });
});
