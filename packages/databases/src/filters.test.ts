// Groups of conditions in a View's filter, each of which counts as one of its lines.

import type {
  ConditionGroup,
  DatabaseSetup,
  RowValues,
  ViewCondition,
  ViewFilter,
} from "@loom/contract";
import { describe, expect, test } from "vitest";
import {
  conditionsOf,
  lostFrom,
  neededBy,
  plainView,
  rowsOf,
  valuesOfNew,
  valuesOverTemplate,
  viewInALine,
  viewTrouble,
  withoutGone,
} from "./index.ts";
import { untouched } from "./testing/untouched.ts";

const today = "2026-12-28";
const setup: DatabaseSetup = {
  properties: [
    { id: "size", position: 0, name: "Size", type: "choice", deleted: false, options: [] },
    { id: "due", position: 1, name: "Due", type: "date", deleted: false },
    { id: "paid", position: 2, name: "Paid", type: "checkbox", deleted: false },
    { id: "gone", position: 3, name: "Gone", type: "number", deleted: true },
  ],
  views: [],
};
setup.properties[0]!.options = ["Small", "Large"].map((name, position) => ({
  id: name,
  position,
  name,
  deleted: false,
}));

const small: ViewCondition = { property: "size", test: "is", value: "Small" };
const isToday: ViewCondition = { property: "due", test: "today" };
const noDay: ViewCondition = { property: "due", test: "empty" };
const paid: ViewCondition = { property: "paid", test: "ticked" };
const deleted: ViewCondition = { property: "gone", test: "empty" };
const group = (match: ConditionGroup["match"], ...filters: ViewCondition[]): ConditionGroup => ({
  match,
  filters,
});
const view = (match: "all" | "any", ...filters: ViewFilter[]) => ({
  ...plainView,
  shown: [],
  match,
  filters,
});

const rows: Record<string, RowValues> = {
  "small, today": { size: "Small", due: today },
  "small, later": { size: "Small", due: "2027-03-01" },
  "small, no day, paid": { size: "Small", paid: true },
  "large, today, paid": { size: "Large", due: today, paid: true },
  "large, no day": { size: "Large" },
};
const show = (asked: ReturnType<typeof view>) =>
  rowsOf(
    Object.keys(rows).map((id) => ({ id, title: id, ...untouched })),
    { setup, view: asked, valuesOf: (id) => rows[id]!, today },
  ).map(({ id }) => id);

describe("which rows fit", () => {
  test("one thing and any of two others", () => {
    expect(show(view("all", small, group("any", isToday, noDay)))).toEqual([
      "small, today",
      "small, no day, paid",
    ]);
  });
  test("one thing or both of two others", () => {
    expect(show(view("any", paid, group("all", small, isToday)))).toEqual([
      "small, today",
      "small, no day, paid",
      "large, today, paid",
    ]);
  });
  test("a group by itself, whatever the View says of its lines", () => {
    const either = ["small, today", "small, no day, paid", "large, today, paid", "large, no day"];
    expect(show(view("all", group("any", isToday, noDay)))).toEqual(either);
    expect(show(view("any", group("any", isToday, noDay)))).toEqual(either);
  });
  test("what is deleted counts for nothing in a group, nor does a group of that alone", () => {
    expect(show(view("all", small, group("any", isToday, deleted)))).toEqual(["small, today"]);
    // Were the group true of every row or of none, a filter where any will do would tell.
    expect(show(view("any", small, group("all", deleted)))).toEqual(show(view("all", small)));
    expect(show(view("all", group("any", deleted)))).toHaveLength(5);
    expect(conditionsOf(setup, view("all", small, group("any", isToday, deleted)))).toEqual([
      small,
      isToday,
    ]);
  });
});

test("a new row has what surely is asked of it", () => {
  const given = (asked: ReturnType<typeof view>) => valuesOfNew(setup, asked, today);
  expect(given(view("all", small, group("all", isToday, paid)))).toEqual({
    size: "Small",
    due: today,
    paid: true,
  });
  expect(given(view("all", small, group("any", isToday, noDay)))).toEqual({ size: "Small" });
  expect(given(view("all", group("any", isToday, deleted)))).toEqual({ due: today });
  expect(given(view("any", group("all", small, isToday)))).toEqual({ size: "Small", due: today });
  expect(given(view("any", paid, group("all", small, isToday)))).toEqual({});
});

test("over a Template too", () => {
  const held = { due: "2026-12-24", size: "Large" };
  expect(valuesOverTemplate(setup, view("all", group("all", small, noDay)), today, held)).toEqual({
    size: "Small",
    due: null,
  });
  expect(valuesOverTemplate(setup, view("all", group("any", small, noDay)), today, held)).toEqual(
    {},
  );
});

test("a View can't be set to a group that asks what can't be, but keeps one it has", () => {
  const odd: ViewCondition = { property: "due", test: "ticked" };
  const none = { filters: [], sorts: [] };
  expect(viewTrouble(setup, none, { filters: [group("any", small, odd)] })).toBe(
    "That can't be asked of Due.",
  );
  const was = { filters: [odd], sorts: [] };
  expect(viewTrouble(setup, was, { filters: [group("any", small, odd)] })).toBeNull();
});

test("what names a Property that isn't there goes from its group, which goes with its last", () => {
  const asked = view("all", group("any", isToday, small), group("all", noDay));
  expect(withoutGone(asked, new Set(["size"])).filters).toEqual([group("any", small)]);
  expect(neededBy(asked)).toEqual([isToday, small, noDay]);
});

test("a View says what its groups have lost", () => {
  const after = {
    ...setup,
    properties: setup.properties.map((each) =>
      each.id === "due" ? { ...each, deleted: true } : each,
    ),
  };
  expect(
    lostFrom(view("all", small, group("any", isToday, paid)), { before: setup, after }),
  ).toEqual(["is no longer filtered by “Due is today”"]);
});

test("a filter in words has its groups in brackets, but one that stands alone", () => {
  const words = (asked: ReturnType<typeof view>) => viewInALine(setup, asked);
  expect(words(view("all", small, group("any", isToday, noDay)))).toContain(
    "rows where Size is Small and (Due is today or Due is empty)",
  );
  expect(words(view("all", group("any", isToday, noDay)))).toContain(
    "rows where Due is today or Due is empty",
  );
  expect(words(view("any", paid, group("all", small, deleted)))).toContain(
    "rows where Paid is checked or Size is Small",
  );
});
