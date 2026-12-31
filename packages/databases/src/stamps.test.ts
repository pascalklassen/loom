// When a row was made and last changed, as Properties: what they say, and that they can be asked
// about, sorted and read by a Formula as a Date can, but never given.

import type { Property, View } from "@loom/contract";
import { describe, expect, test } from "vitest";
import {
  canTake,
  dayProperties,
  dueDateOf,
  fittingValue,
  groupsFrom,
  isSettable,
  kindTrouble,
  rowsOf,
  typeTrouble,
  valueInWords,
  valuesOfNew,
  workedOut,
} from "./index.ts";
import { momentAt } from "./testing/untouched.ts";

const property = (id: string, type: Property["type"], more: Partial<Property> = {}): Property => ({
  id,
  position: 0,
  name: id[0]!.toUpperCase() + id.slice(1),
  type,
  deleted: false,
  ...more,
});
const created = property("created", "created");
const edited = property("edited", "edited");
const properties = [
  created,
  edited,
  property("due", "date"),
  property("age", "formula", { formula: "TODAY()-{property:created}" }),
];
const today = "2026-12-31";
const at = (moment: string) => Date.parse(`${moment}Z`);
const row = (id: string, createdAt: string, updatedAt = createdAt) => ({
  id,
  title: id,
  parentId: "jobs",
  createdAt: at(createdAt),
  updatedAt: at(updatedAt),
});
const rows = [
  row("mow", "2026-12-28T09:05:00", "2026-12-31T08:00:00"),
  row("rake", "2026-12-31T10:00:10"),
  // In the same minute as the one before it.
  row("dig", "2026-12-31T10:00:40"),
];
const { setup, valuesOf } = workedOut({
  id: "jobs",
  name: "Jobs",
  setup: { properties },
  others: [],
  valuesOf: () => ({}),
  pages: () => rows,
  today,
  momentAt,
});
const show = (view: Partial<View>) =>
  rowsOf(rows, {
    setup,
    view: { match: "all", filters: [], sorts: [], ...view },
    valuesOf,
    today,
  }).map(({ id }) => id);

test("they say the day and the time, for rows that hold nothing", () => {
  expect(valuesOf("mow")).toMatchObject({
    created: "2026-12-28T09:05",
    edited: "2026-12-31T08:00",
    age: 3,
  });
  expect(valueInWords(edited, valuesOf("mow")["edited"]!, { today })).toBe("Today, 08:00");
  expect(valuesOf("gone")["created"]).toBeUndefined();
});

test("rows are sorted by them to the second, and filtered as by a Date", () => {
  expect(show({ sorts: [{ property: "created", down: true }] })).toEqual(["dig", "rake", "mow"]);
  expect(show({ sorts: [{ property: "edited", down: false }] })).toEqual(["mow", "rake", "dig"]);
  expect(show({ filters: [{ property: "created", test: "today" }] })).toEqual(["rake", "dig"]);
  expect(show({ filters: [{ property: "edited", test: "today" }] })).toHaveLength(3);
});

describe("nobody sets them", () => {
  test("a new row isn't given one where the View asks for today", () => {
    const filters = [
      { property: "created", test: "today" as const },
      { property: "due", test: "today" as const },
    ];
    expect(valuesOfNew(setup, { match: "all", filters }, today)).toEqual({ due: today });
  });

  test("no value fits, no other type becomes one, and none is due or taken over", () => {
    expect(isSettable(created)).toBe(false);
    expect(fittingValue(created, today)).toBeUndefined();
    expect(kindTrouble(created, "date", properties)).not.toBeNull();
    expect(kindTrouble(properties[2]!, "edited", properties)).not.toBeNull();
    expect(typeTrouble("created", properties)).toBeNull();
    expect(dueDateOf({ properties, dueDate: "created" })).toBeUndefined();
    expect(canTake(properties[2]!, created)).toBe(false);
  });
});

test("a calendar and groups go by them", () => {
  expect(dayProperties({ properties }).map(({ id }) => id)).toEqual(["due", "created", "edited"]);
  expect(groupsFrom({ properties }, { groups: { property: "created" } })).toEqual({
    by: created,
    step: "month",
  });
});
