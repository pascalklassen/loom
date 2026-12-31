// What a Custom block asks to change of its rows, read by names, and when it may.

import type { BlockValues } from "@loom/blocks";
import type { Property, RowValues } from "@loom/contract";
import { expect, test } from "vitest";
import { blockRows, blockValues, readsElsewhere, workedOut } from "./index.ts";
import { momentAt, untouched } from "./testing/untouched.ts";

const property = (id: string, type: Property["type"], more: Partial<Property> = {}): Property => ({
  id,
  position: 0,
  name: id[0]!.toUpperCase() + id.slice(1),
  type,
  deleted: false,
  ...more,
});
const option = (name: string, position: number, part?: "todo" | "done") => ({
  id: `${name}-id`,
  position,
  name,
  deleted: false,
  ...(part ? { part } : {}),
});
const properties = [
  property("state", "status", {
    options: [option("Open", 0, "todo"), option("Done", 1, "done")],
    was: ["Progress"],
  }),
  property("wood", "choice", { options: [option("Oak, old", 0), option("Ash", 1)] }),
  property("tags", "tags", { options: [option("Big", 0), option("Red", 1)] }),
  property("cost", "number"),
  property("due", "date"),
  property("paid", "checkbox"),
  property("under", "pages", { single: true }),
  property("sum", "formula", { formula: "1 + 1" }),
];
const today = "2026-12-20";
const held: Record<string, RowValues> = { one: { under: ["two"] }, two: { under: ["other"] } };
const given = blockRows({
  setup: { properties },
  rows: ["one", "two"].map((id) => ({ id, title: id, icon: null, ...untouched })),
  valuesOf: (id) => held[id] ?? {},
  colourOf: () => null,
  titleOf: (id) => id,
  today,
  mayChange: true,
  mayAdd: true,
});
const read = (values: BlockValues) => blockValues({ properties }, values, { given, today });

test("values are read by the names the block was given, also by the ones before", () => {
  expect(
    read({
      Progress: "Done",
      Wood: "Oak, old",
      Tags: ["Red", "Big"],
      Cost: 12.5,
      Due: "2026-12-24",
      Paid: false,
      Under: "two",
    }),
  ).toEqual({
    values: {
      state: "Done-id",
      wood: "Oak, old-id",
      tags: ["Red-id", "Big-id"],
      cost: 12.5,
      due: "2026-12-24",
      paid: null,
      under: ["two"],
    },
  });
  expect(read({ Wood: null, Tags: [], Cost: "" })).toEqual({
    values: { wood: null, tags: null, cost: null },
  });
  // Out of a row's links, though it is no row itself.
  expect(read({ Under: ["other"] })).toEqual({ values: { under: ["other"] } });
});

test("what can't be read says why", () => {
  const troubles: [BlockValues, RegExp][] = [
    [{ Price: 1 }, /no Property called “Price”/],
    [{ Sum: 3 }, /“Sum” is a Formula/],
    [{ State: null }, /never empty/],
    [{ Wood: "Elm" }, /“Wood” can't be "Elm"/],
    [{ Wood: ["Ash", "Oak, old"] }, /one value/],
    [{ Cost: "a lot" }, /“Cost” can't be "a lot"/],
    // A title or any other id says nothing about what the block was given.
    [{ Under: "hidden" }, /takes ids/],
    [{ Under: ["one", "two"] }, /one Page at most/],
    [{ constructor: "x" }, /no Property/],
  ];
  for (const [values, why] of troubles) {
    expect(read(values)).toEqual({ trouble: expect.stringMatching(why) });
  }
});

const isElsewhere = (id: string) => ["yards", "dock"].includes(id);
test("rows are told of what is elsewhere by a link, and by a Formula that follows one", () => {
  const boat = property("boat", "pages", { linksTo: "boats" });
  const look = (own: Property[], values: Record<string, RowValues>) =>
    workedOut({
      id: "boats",
      name: "Boats",
      setup: { properties: own },
      others: [{ id: "yards", name: "Yards", properties: [boat] }],
      valuesOf: (rowId) => values[rowId] ?? {},
      pages: () => [
        { id: "raft", title: "Raft", parentId: "boats", ...untouched },
        { id: "dock", title: "Dock", parentId: "yards", ...untouched },
      ],
      momentAt,
      today,
    });
  const yard = property("yard", "pages");
  const linked = { raft: { yard: ["dock"] } };
  expect(readsElsewhere(look([yard], linked), ["raft"], isElsewhere)).toBe(true);
  expect(readsElsewhere(look([yard], {}), ["raft"], isElsewhere)).toBe(false);
  expect(readsElsewhere(look([yard], linked), ["raft"], () => false)).toBe(false);
  // The row holds nothing of it itself: a Formula counts who links to it.
  const count = property("count", "formula", { formula: "COUNTA({linked:boat})" });
  const linking = { dock: { boat: ["raft"] } };
  expect(look([count], linking).valuesOf("raft")["count"]).toBe(1);
  expect(readsElsewhere(look([count], linking), ["raft"], isElsewhere)).toBe(true);
  const own = property("own", "formula", { formula: "1+1" });
  expect(readsElsewhere(look([own], linking), ["raft"], isElsewhere)).toBe(false);
});

const moved = (value: string | null, due: string) =>
  blockValues({ properties }, { Due: value }, { given, held: { due }, today });

test("A Date a block moves keeps the reminder of its own, which the block isn't told of", () => {
  expect(moved("2026-12-29T10:00", "2026-12-28T14:30 -30m")).toEqual({
    values: { due: "2026-12-29T10:00 -30m" },
  });
  expect(moved("2026-12-29", "2026-12-28 -1dT18:00")).toEqual({
    values: { due: "2026-12-29 -1dT18:00" },
  });
  // Half an hour before a whole day is no time.
  expect(moved("2026-12-29", "2026-12-28T14:30 -30m")).toEqual({ values: { due: "2026-12-29" } });
  expect(moved(null, "2026-12-28 -1dT18:00")).toEqual({ values: { due: null } });
});
