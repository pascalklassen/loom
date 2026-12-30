// When a Date gets today by itself: in a new row, and as what it follows changes.

import type { Property, RowValues, TodayWhen } from "@loom/contract";
import { describe, expect, test } from "vitest";
import { pressOf, tidyTodayWhen, todayIn, todayWhenInWords, todayWhenTrouble } from "./index.ts";

const today = "2026-12-15";
const property = (id: string, type: Property["type"], more: Partial<Property> = {}): Property => ({
  id,
  position: 0,
  name: id[0]!.toUpperCase() + id.slice(1),
  type,
  deleted: false,
  ...more,
});
const balance = property("balance", "number");
const paid = property("paid", "checkbox");
const date = (id: string, changed: string[], made = false, more: Partial<Property> = {}) =>
  property(id, "date", { todayWhen: { made, changed }, ...more });

const next = (properties: Property[], held: RowValues, changed: string[], given = changed) =>
  todayIn({ properties }, { held, given, changed, today });
const inNew = (properties: Property[], held: RowValues, given: string[] = Object.keys(held)) =>
  todayIn(
    { properties },
    { held, given, changed: given.filter((id) => held[id] !== undefined), today, isNew: true },
  );

describe("a row that is there", () => {
  const updated = date("updated", ["balance"]);
  test("gets today as what it follows changes, and nothing for anything else", () => {
    expect(
      next([balance, paid, updated], { balance: 5, updated: "2026-12-01" }, ["balance"]),
    ).toEqual({ updated: today });
    expect(next([balance, paid, updated], { balance: 5, paid: true }, ["paid"])).toEqual({});
    expect(next([balance, updated], { balance: 5, updated: today }, ["balance"])).toEqual({});
  });

  test("keeps the day that was given along with it", () => {
    const held = { balance: 5, updated: "2026-12-01" };
    expect(next([balance, updated], held, ["balance"], ["balance", "updated"])).toEqual({});
  });

  test("is empty again once all that it follows is", () => {
    const on = date("on", ["paid", "balance"]);
    expect(next([balance, paid, on], { balance: 5, on: "2026-12-01" }, ["paid"])).toEqual({
      on: today,
    });
    expect(next([balance, paid, on], { on: "2026-12-01" }, ["paid"])).toEqual({ on: null });
  });

  test("a Date can follow a Date, also in a circle", () => {
    const one = date("one", ["balance", "two"]);
    const two = date("two", ["one"]);
    expect(next([two, one, balance], { balance: 5 }, ["balance"])).toEqual({
      one: today,
      two: today,
    });
  });

  test("what is in the Trash counts for nothing", () => {
    expect(next([{ ...balance, deleted: true }, updated], { balance: 5 }, ["balance"])).toEqual({});
    expect(next([balance, { ...updated, deleted: true }], { balance: 5 }, ["balance"])).toEqual({});
  });

  test("a new row's Date stays as it is in one that is there", () => {
    expect(next([balance, date("bought", [], true)], { balance: 5 }, ["balance"])).toEqual({});
  });
});

describe("a new row", () => {
  const bought = date("bought", [], true);
  test("has today, but for a day it was given, by a Template too, or given as empty", () => {
    expect(inNew([bought], {})).toEqual({ bought: today });
    expect(inNew([bought], { bought: "2026-12-01" })).toEqual({});
    expect(inNew([bought], { bought: "2026-12-01" }, [])).toEqual({});
    expect(inNew([bought], {}, ["bought"])).toEqual({});
  });

  test("has it as well where it comes with a value for what a Date follows", () => {
    const updated = date("updated", ["balance"]);
    expect(inNew([balance, updated], { balance: 5 })).toEqual({ updated: today });
    expect(inNew([balance, updated], {}, ["balance"])).toEqual({});
  });
});

test("a press brings along what follows from it, unless the Button sets that itself", () => {
  const updated = date("updated", ["paid"]);
  const button = { sets: [{ property: "paid", to: true }] };
  const around = { values: {}, today, homeOf: () => null };
  expect(pressOf({ properties: [paid, updated] }, button, around)).toEqual({
    is: "ready",
    values: { paid: true, updated: today },
  });
  const both = { sets: [...button.sets, { property: "updated", to: "2026-12-01" }] };
  expect(pressOf({ properties: [paid, updated] }, both, around)).toEqual({
    is: "ready",
    values: { paid: true, updated: "2026-12-01" },
  });
});

const words = (todayWhen: TodayWhen) =>
  todayWhenInWords({ id: "on", todayWhen }, [balance, paid, property("on", "date")]);
test("says when, by the names there are", () => {
  expect(words({ made: true, changed: [] })).toBe("in each new row");
  expect(words({ made: true, changed: ["balance", "paid", "gone"] })).toBe(
    "in each new row and when Balance or Paid changes",
  );
  expect(words({ made: false, changed: ["gone"] })).toBe("");
});

test("is refused where it can't be, and is nothing where it says nothing", () => {
  const on = date("on", ["gone"]);
  const sum = property("sum", "formula");
  const trouble = (changed: string[], of = on) =>
    todayWhenTrouble({ properties: [balance, sum, on] }, of, { made: false, changed });
  expect(trouble(["balance", "gone"])).toBeNull();
  expect(trouble(["other"])).toBe("There's no such Property in this Database anymore.");
  expect(trouble(["on"])).toBe("On can't go by itself.");
  expect(trouble(["sum"])).toBe("On can't go by Sum, which nobody fills in.");
  expect(trouble([], balance)).toBe("Loom puts today only in a Date.");
  expect(tidyTodayWhen({ made: false, changed: [] })).toBeNull();
  expect(tidyTodayWhen({ made: false, changed: ["a", "a"] })).toEqual({
    made: false,
    changed: ["a"],
  });
});
