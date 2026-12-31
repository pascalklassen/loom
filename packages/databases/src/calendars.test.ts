// What a calendar makes of its rows, as tables of input and answer.

import type { DatabaseSetup, Property, RowValues } from "@loom/contract";
import { describe, expect, test } from "vitest";
import {
  barsIn,
  dayProperties,
  daysFrom,
  layoutSet,
  rowsAsDrawn,
  rowsByDay,
  rowsOnDays,
  setupChangesInWords,
  toldIn,
  viewInALine,
  viewTrouble,
  type Gives,
} from "./index.ts";
import { newView } from "./views.ts";

const property = (
  id: string,
  type: Property["type"],
  more: Partial<Property> & Gives = {},
): Property => ({
  id,
  position: 0,
  name: id[0]!.toUpperCase() + id.slice(1),
  type,
  deleted: false,
  ...more,
});
const paid = property("paid", "date");
const due = property("due", "date");
const gone = property("gone", "date", { deleted: true });
const next = property("next", "formula", { formula: "", gives: "date" });
const sum = property("sum", "formula", { formula: "", gives: "number" });
const broken = property("broken", "formula", { formula: "" });
const shelf = property("shelf", "choice", { options: [] });
const setup = { properties: [next, paid, gone, due, sum, broken, shelf], dueDate: "due" };

const trouble = (on: string, was: string | null = null) =>
  viewTrouble(setup, { filters: [], sorts: [], on: was }, { on });
describe("a calendar's days come from", () => {
  test.each<[string, Pick<DatabaseSetup, "properties" | "dueDate">, string[]]>([
    ["the due date first, then Dates, then Formulas that give one", setup, ["due", "paid", "next"]],
    [
      "the first Date where none is marked",
      { properties: setup.properties },
      ["paid", "due", "next"],
    ],
    [
      "none that is deleted, though it was the due date",
      { properties: [gone], dueDate: "gone" },
      [],
    ],
  ])("%s", (_, of, ids) => expect(dayProperties(of).map(({ id }) => id)).toEqual(ids));

  test.each<[string, string | null, object]>([
    ["what the View names", "paid", { on: paid }],
    ["a Formula that gives a date", "next", { on: next }],
    ["nothing before that is said", null, { on: null, lost: null }],
    ["nothing once it was deleted, and it is still known", "gone", { on: null, lost: gone }],
    ["nothing once a Formula doesn't work", "broken", { on: null, lost: broken }],
    ["nothing once it left the Trash too", "other", { on: null, lost: null }],
  ])("%s", (_, on, from) => expect(daysFrom(setup, { on })).toEqual(from));

  test("only what gives days", () => {
    expect(trouble("due")).toBeNull();
    expect(trouble("next")).toBeNull();
    expect(trouble("sum")).toBe(
      "A calendar's days come from a Date, or a Formula that gives one, not from Sum.",
    );
    expect(trouble("other")).toMatch("no such Property");
    // What stands in it already may stay.
    expect(trouble("sum", "sum")).toBeNull();
  });
});

describe("a View that becomes a calendar", () => {
  test.each<[string, string | null, string | null]>([
    ["takes the due date", null, "due"],
    ["has the days it had before", "paid", "paid"],
    ["takes another where those were deleted", "gone", "due"],
  ])("%s", (_, on, to) =>
    expect(layoutSet(setup, "calendar", { by: null, on })).toEqual({ layout: "calendar", on: to }),
  );
  test("goes on naming what was deleted where there is no other", () => {
    const only = { properties: [gone, shelf] };
    expect(layoutSet(only, "calendar", { by: null, on: "gone" }).on).toBe("gone");
    expect(layoutSet(only, "calendar").on).toBeNull();
    expect(layoutSet(only, "board")).toEqual({ layout: "board", by: "shelf" });
  });
});

const held: Record<string, RowValues> = {
  late: { due: "2027-01-05" },
  none: {},
  early: { due: "2026-12-31" },
  also: { due: "2027-01-05" },
};
const rows = Object.keys(held).map((id) => ({ id }));
const valuesOf = (id: string) => held[id]!;

test("each day has its rows in the order they came in", () => {
  const { days, none } = rowsByDay(rows, { on: due, valuesOf });
  expect([...days].map(([day, all]) => [day, all.map(({ id }) => id)])).toEqual([
    ["2027-01-05", ["late", "also"]],
    ["2026-12-31", ["early"]],
  ]);
  expect(none).toEqual([{ id: "none" }]);
});

const spans: Record<string, RowValues> = {
  trip: { due: "2027-01-01/2027-01-06" },
  short: { due: "2027-01-05/2027-01-06" },
  long: { due: "2027-01-05T14:30/2027-01-20T09:00" },
  day: { due: "2027-01-05" },
  later: { due: "2027-01-07/2027-01-08" },
  over: { due: "2026-12-01/2026-12-31" },
  none: {},
};
const overDays = Object.keys(spans).map((id) => ({ id }));
const week = {
  on: due,
  valuesOf: (id: string) => spans[id]!,
  stretch: { from: "2027-01-04", to: "2027-01-10" },
};

test("rows over several days have lanes in each week, cut to it", () => {
  const told = barsIn(overDays, week).map(
    ({ row, from, to, lane, isFromBefore, goesOn }) =>
      `${row.id} ${isFromBefore ? "<" : ""}${from.slice(8)}-${to.slice(8)}${goesOn ? ">" : ""} ${lane}`,
  );
  expect(told).toEqual(["trip <04-06 0", "long 05-10> 1", "short 05-06 2", "later 07-08 0"]);
});

test("a day has the rows that go on over it, before those of its own", () => {
  const days = rowsOnDays(rowsByDay(overDays, week), week);
  expect([...days].map(([day, all]) => [day, all.map(({ id }) => id).join(" ")])).toEqual([
    ["2027-01-04", "trip"],
    ["2027-01-05", "trip long short day"],
    ["2027-01-06", "trip long short"],
    ["2027-01-07", "long later"],
    ["2027-01-08", "long later"],
    ["2027-01-09", "long"],
    ["2027-01-10", "long"],
  ]);
});

const calendar = newView({ name: "Month", layout: "calendar", on: "due", shown: ["paid"] }, 0, "v");
test("written as a table it goes day by day, says the day, and has those without one last", () => {
  const inOrder = rowsAsDrawn(rows, { setup, view: calendar, valuesOf });
  expect(inOrder.map(({ id }) => id)).toEqual(["early", "late", "also", "none"]);
  expect(toldIn(setup, calendar)).toEqual([due, paid]);
  expect(toldIn(setup, { ...calendar, shown: ["paid", "due"] })).toEqual([paid, due]);
});

test("its history says what its days come from", () => {
  const table = { ...calendar, layout: "table" as const, on: null };
  const words = (from: typeof calendar, to: typeof calendar) =>
    setupChangesInWords({ ...setup, views: [from] }, { ...setup, views: [to] }, () => "");
  expect(words(table, calendar)).toEqual([
    "Made “Month” a calendar",
    "“Month” takes its days from Due",
  ]);
  expect(viewInALine({ ...setup, views: [] }, calendar)).toBe("Calendar by Due");
});
