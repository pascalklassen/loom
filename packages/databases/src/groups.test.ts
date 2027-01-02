// Rows put together in groups, and what is worked out over them, as tables of input and
// answer. Today is Monday, 28 December 2026.

import type { Property, RowValues, StoredValue, TotalKind, View } from "@loom/contract";
import { describe, expect, test } from "vitest";
import {
  figureName,
  groupProperties,
  groupsFrom,
  groupsOf,
  newGroups,
  newView,
  rowsBehind,
  nextStep,
  skippedGroups,
  stepInWords,
  stepStart,
  totalInFull,
  totalInWords,
  totalName,
  totalsIn,
  totalsShown,
  usualTotal,
  viewTrouble,
  withTotal,
  workTotal,
  type Failure,
} from "./index.ts";

const today = "2026-12-28";

const property = (
  id: string,
  type: Property["type"],
  more: Partial<Property> & { gives?: Property["type"] } = {},
): Property => ({
  id,
  position: 0,
  name: id[0]!.toUpperCase() + id.slice(1),
  type,
  deleted: false,
  ...more,
});
const options = (...names: string[]) =>
  names.map((name, position) => ({ id: name, position, name, deleted: false }));
const setup = {
  properties: [
    property("status", "status", { options: options("Waiting", "Doing", "Done") }),
    // Not in the order of the alphabet.
    property("size", "choice", { options: options("Small", "Middling", "Large") }),
    property("needs", "tags", { options: options("Rope", "Ladder") }),
    property("due", "date"),
    property("hours", "number"),
    property("cost", "number", { look: "euro" }),
    property("share", "number", { look: "percent" }),
    property("watered", "checkbox"),
    property("bed", "pages", { single: true }),
    property("plans", "pages"),
    property("light", "formula", { gives: "text" }),
    property("late", "formula", { gives: "checkbox" }),
    property("rate", "formula", { gives: "number" }),
    property("gone", "choice", { options: options("A"), deleted: true }),
  ],
};
const rows = (...held: RowValues[]) => ({
  all: held.map((_, index) => ({ id: String(index) })),
  valuesOf: (id: string) => held[Number(id)]!,
});

const titleOf = (id: string) => ({ north: "North bed", south: "South bed" })[id] ?? "";
/** Each group as its name and the rows in it. */
function grouped(
  groups: { property: string; step?: "day" | "week" | "month" | "quarter" | "year" },
  held: (StoredValue | undefined)[],
  sorts: { property: string; down: boolean }[] = [],
) {
  const from = groupsFrom(setup, { groups });
  if (!from.by) throw new Error("No groups");
  const { all, valuesOf } = rows(
    ...held.map((value): RowValues => (value === undefined ? {} : { [groups.property]: value })),
  );
  return groupsOf(all, from, { valuesOf, setup, view: { sorts }, today, titleOf }).map(
    ({ name, rows: its }) => [name, its.map(({ id }) => Number(id))],
  );
}

/** What each group stands for, of a row that holds this and one that holds nothing. */
const valueOf = (name: string, held: StoredValue, step?: "day" | "month") => {
  const from = groupsFrom(setup, { groups: { property: name, ...(step && { step }) } });
  if (!from.by) throw new Error("No groups");
  const { all, valuesOf } = rows({ [name]: held }, {});
  return groupsOf(all, from, { valuesOf, setup, view: { sorts: [] } }).map((each) => each.value);
};

/** A total over rows that hold these. */
const of = (
  id: string | null,
  total: TotalKind,
  held: (StoredValue | undefined)[],
  failures: Record<string, Failure> = {},
) => {
  const found = id === null ? null : setup.properties.find((each) => each.id === id)!;
  const { all, valuesOf } = rows(
    ...held.map((value): RowValues => (value === undefined ? {} : { [id ?? ""]: value })),
  );
  return workTotal(
    all,
    { property: found, total },
    { valuesOf, failureOf: (rowId) => failures[rowId] },
  );
};

describe("groups", () => {
  test("come from what a row has one of at most", () => {
    expect(groupProperties(setup).map(({ id }) => id)).toEqual([
      "status",
      "size",
      "due",
      "watered",
      "bed",
      "late",
    ]);
  });

  test("of a choice stand in the person's order, those without one last", () => {
    expect(grouped({ property: "size" }, ["Large", undefined, "Small", "Large"])).toEqual([
      ["Small", [2]],
      ["Large", [0, 3]],
      ["No Size", [1]],
    ]);
  });

  test("turn round with the sorting", () => {
    const held = ["Small", undefined, "Large"];
    expect(grouped({ property: "size" }, held, [{ property: "size", down: true }])).toEqual([
      ["Large", [2]],
      ["Small", [0]],
      ["No Size", [1]],
    ]);
    // Sorted by something else, they stay as they are.
    expect(grouped({ property: "size" }, held, [{ property: "due", down: true }])[0]).toEqual([
      "Small",
      [0],
    ]);
  });

  test("of a deleted value are without one", () => {
    expect(grouped({ property: "size" }, ["Huge"])).toEqual([["No Size", [0]]]);
  });

  test.each([
    ["day", ["28 Dec 2025", "Today", "Tomorrow"]],
    ["week", ["22 Dec to 28 Dec 2025", "28 Dec to 3 Jan 2027"]],
    ["month", ["December 2025", "December 2026"]],
    ["quarter", ["Q4 2025", "Q4 2026"]],
    ["year", ["2025", "2026"]],
  ] as const)("of a Date by %s", (step, names) => {
    const held = ["2026-12-29", "2026-12-28", "2025-12-28"];
    const found = grouped({ property: "due", step }, held).map(([name]) => name);
    expect(found).toEqual(names);
  });

  test("of a Checkbox are two", () => {
    expect(grouped({ property: "watered" }, [undefined, true])).toEqual([
      ["Watered", [1]],
      ["Not Watered", [0]],
    ]);
  });

  test("of a Formula can be without a value too", () => {
    expect(grouped({ property: "late" }, [undefined, false, true])).toEqual([
      ["Late", [2]],
      ["Not Late", [1]],
      ["No Late", [0]],
    ]);
  });

  test("of Pages go by their titles", () => {
    expect(grouped({ property: "bed" }, [["south"], ["north"], undefined])).toEqual([
      ["North bed", [1]],
      ["South bed", [0]],
      ["No Bed", [2]],
    ]);
  });

  test("say what a row holds to stand there, where one value does", () => {
    expect(valueOf("size", "Small")).toEqual(["Small", null]);
    expect(valueOf("due", today, "day")).toEqual([today, null]);
    expect(valueOf("due", today, "month")).toEqual([undefined, null]);
    expect(valueOf("watered", true)).toEqual([true, null]);
    expect(valueOf("bed", ["north"])).toEqual([["north"], null]);
    expect(valueOf("late", true)).toEqual([undefined, undefined]);
    // A Task always has a status.
    expect(valueOf("status", "Doing")).toEqual(["Doing", undefined]);
  });

  test("a Date starts by its months", () => {
    expect(newGroups(setup.properties[3]!)).toEqual({ property: "due", step: "month" });
    expect(newGroups(setup.properties[1]!)).toEqual({ property: "size" });
  });

  test("say why there are none", () => {
    const why = (name: string) => skippedGroups(setup, { groups: { property: name } });
    expect(why("size")).toBeNull();
    expect(skippedGroups(setup, { groups: null })).toBeNull();
    expect(why("gone")).toEqual({ name: "Gone", why: "was deleted, so rows stand in no groups" });
    expect(why("needs")?.why).toMatch(/can't group rows anymore/);
  });
});

describe("the days that go together", () => {
  test.each([
    ["week", "2027-01-03", "2026-12-28", "2027-01-04"],
    ["month", "2026-12-31", "2026-12-01", "2027-01-01"],
    ["quarter", "2026-12-31", "2026-10-01", "2027-01-01"],
    ["quarter", "2026-02-28", "2026-01-01", "2026-04-01"],
    ["year", "2028-02-29", "2028-01-01", "2029-01-01"],
    ["day", "2028-02-29", "2028-02-29", "2028-03-01"],
    ["week", "1969-12-31", "1969-12-29", "1970-01-05"],
  ] as const)("%s of %s", (step, day, start, next) => {
    expect(stepStart(day, step)).toBe(start);
    expect(nextStep(start, step)).toBe(next);
  });

  test("a week within one year names it once", () => {
    expect(stepInWords("2026-06-01", "week", today)).toBe("1 Jun to 7 Jun 2026");
    expect(stepInWords("2026-12-28", "week", today)).toBe("28 Dec to 3 Jan 2027");
  });
});

describe("totals", () => {
  test.each([
    [null, "count", [undefined, undefined], "2"],
    ["hours", "sum", [0.1, 0.2, undefined], "0.3"],
    ["hours", "sum", [], "0"],
    ["cost", "sum", [1200, 34.5], "€1,234.50"],
    ["cost", "average", [10, 10, 11], "€10.33"],
    ["hours", "average", [1, undefined, 2], "1.5"],
    ["hours", "average", [2, 2], "2"],
    ["hours", "average", [undefined], ""],
    ["share", "average", [0.5, 0.25, 0.25], "33.33%"],
    ["hours", "smallest", [3, -2, undefined], "-2"],
    ["hours", "largest", [3, -2, undefined], "3"],
    ["hours", "filled", [0, undefined], "1"],
    ["hours", "empty", [0, undefined], "1"],
    // How many there are is no money.
    ["cost", "filled", [1, 2], "2"],
    ["due", "earliest", ["2027-01-05", "2026-12-28"], "Today"],
    ["due", "latest", ["2027-01-05", undefined], "5 Jan 2027"],
    ["due", "latest", [undefined], ""],
    ["watered", "ticked", [true, undefined, true], "2"],
    ["size", "filled", ["Small", "Huge"], "1"],
    // Each once, as they come or in the person's order, and nothing that was deleted.
    ["light", "values", ["On track"], "On track"],
    ["light", "values", ["Late", undefined, "On track", "Late"], "Late, On track"],
    ["light", "values", [undefined], ""],
    ["light", "values", ["a", "b", "c", "d", "e", "f", "g"], "a, b, c, d, e and 2 more"],
    ["size", "values", ["Large", "Huge", "Small", "Large"], "Small, Large"],
    ["status", "values", ["Doing"], "Doing"],
  ] as const)("%s, %s of %j is %s", (id, total, held, words) => {
    expect(totalInWords(of(id, total, [...held]), today)).toBe(words);
  });

  test("each of several Tags counts by itself", () => {
    const words = totalInWords(of("needs", "values", [["Ladder"], ["Rope", "Ladder"]]));
    expect(words).toBe("Rope, Ladder");
  });

  test("fails with the row it can't be worked out for", () => {
    const failure = { error: "#DIV/0!", why: "It divides by 0." };
    const failed = of("rate", "sum", [1, undefined, 2], { 1: failure });
    expect(failed).toMatchObject({ failure, row: "1" });
    expect(totalInWords(failed)).toBe("#DIV/0!");
  });

  test("waits as its Formula does", () => {
    const failure = { waits: true as const, error: "…", why: "On their way." };
    expect(of("rate", "sum", [undefined], { 0: failure })).toMatchObject({ row: null });
  });

  test("of what is gone, or of another type now, don't count", () => {
    const totals = [
      { property: "title", total: "count" as const },
      { property: "gone", total: "filled" as const },
      { property: "size", total: "sum" as const },
      { property: "rate", total: "sum" as const },
    ];
    expect(totalsIn(setup, { totals }).map(totalName)).toEqual(["Count", "Rate"]);
  });

  test("are one for each column", () => {
    const hours = { property: "hours", total: "sum" as const };
    const title = { property: "title", total: "count" as const };
    expect(withTotal([], "hours", { total: "sum" })).toEqual([hours]);
    expect(withTotal([hours, title], "hours", { total: "average" })).toEqual([
      { ...hours, total: "average" },
      title,
    ]);
    expect(withTotal([hours, title], "hours", { total: null })).toEqual([title]);
    expect(withTotal([title], "hours", { total: null })).toEqual([title]);
  });

  test("keep what the person calls them, until that is taken back", () => {
    const hours = { property: "hours", total: "sum" as const };
    const left = { ...hours, label: "Left" };
    expect(withTotal([hours], "hours", { label: "Left" })).toEqual([left]);
    expect(withTotal([left], "hours", { total: "average" })).toEqual([
      { ...left, total: "average" },
    ]);
    expect(withTotal([left], "hours", { label: null })).toEqual([hours]);
    expect(withTotal([], "hours", { label: "Left" })).toEqual([]);
    const [counts] = totalsIn(setup, { totals: [left] });
    expect(totalName(counts!)).toBe("Left");
    expect(totalInFull(counts!)).toBe("Sum of Hours, called “Left”");
  });
});

describe("the rows behind a total", () => {
  const { all, valuesOf } = rows(
    { hours: 2 },
    { light: "Late" },
    { hours: 5, watered: true, light: "On track" },
    { hours: 5 },
  );
  const behind = (
    id: string | null,
    total: TotalKind,
    failureOf: () => Failure | undefined = () => undefined,
  ) => {
    const found = setup.properties.find((each) => each.id === id) ?? null;
    const came = workTotal(all, { property: found, total }, { valuesOf, failureOf });
    return rowsBehind(all, came, valuesOf).map((row) => row.id);
  };
  test.each<[string | null, TotalKind, string[]]>([
    [null, "count", ["0", "1", "2", "3"]],
    ["hours", "sum", ["0", "2", "3"]],
    ["hours", "largest", ["2", "3"]],
    ["hours", "smallest", ["0"]],
    ["hours", "empty", ["1"]],
    ["watered", "ticked", ["2"]],
    ["due", "earliest", []],
    ["light", "values", ["1", "2"]],
  ])("of %s, %s", (id, total, expected) => {
    expect(behind(id, total)).toEqual(expected);
  });

  test("is the one it can't be worked out for", () => {
    expect(behind("rate", "sum", () => ({ error: "#DIV/0!", why: "It divides by 0." }))).toEqual([
      "0",
    ]);
  });
});

test("figures show a View's totals, and count its rows while there are none", () => {
  const view = newView({ name: "Now", shown: [], layout: "figures" }, 0, "v");
  const shown = (totals: View["totals"]) =>
    totalsShown({ ...setup, views: [] }, { ...view, totals }).map(figureName);
  expect(shown([])).toEqual(["Rows"]);
  // What it added up is gone.
  expect(shown([{ property: "gone", total: "filled" }])).toEqual(["Rows"]);
  expect(
    shown([
      { property: "hours", total: "sum" },
      { property: "cost", total: "average" },
    ]),
  ).toEqual(["Hours", "Average Cost"]);
});

test("a figure of a text says what it is before anyone picks, a table how many there are", () => {
  const light = setup.properties.find(({ id }) => id === "light");
  expect(usualTotal(light, { layout: "figures" })).toBe("values");
  expect(usualTotal(light, { layout: "table" })).toBe("filled");
  expect(usualTotal(undefined, { layout: "figures" })).toBe("count");
});

describe("what a View can't be set to", () => {
  const was = { filters: [], sorts: [], groups: null, totals: [] };
  test.each([
    [{ groups: { property: "needs" } }, "Rows can't be grouped by Needs."],
    [{ groups: { property: "size", step: "month" as const } }, /Only a Date/],
    [{ groups: { property: "nowhere" } }, /no such Property/],
    [{ totals: [{ property: "size", total: "sum" as const }] }, "Size has no such total."],
    [{ totals: [{ property: "title", total: "sum" as const }] }, "Rows can only be counted."],
    [
      {
        totals: [
          { property: "hours", total: "sum" as const },
          { property: "hours", total: "average" as const },
        ],
      },
      /one total for each/,
    ],
  ])("%j", (to, why) => {
    expect(viewTrouble(setup, was, to)).toMatch(why);
  });

  test("what stands there already may stay", () => {
    const groups = { property: "needs" };
    expect(viewTrouble(setup, { ...was, groups }, { groups })).toBeNull();
  });
});
