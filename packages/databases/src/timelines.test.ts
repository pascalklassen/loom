import type { Property, RowValues } from "@loom/contract";
import { describe, expect, test } from "vitest";
import {
  daysIn,
  layoutSet,
  lostFrom,
  movedBy,
  onTimeline,
  placeOf,
  plainView,
  spanInWords,
  ticksOf,
  toldIn,
  untilOf,
} from "./index.ts";

const property = (id: string, type: Property["type"], more: Partial<Property> = {}): Property => ({
  id,
  position: 0,
  name: id[0]!.toUpperCase() + id.slice(1),
  type,
  deleted: false,
  ...more,
});
const [begins, ends] = [property("begins", "date"), property("ends", "date")];
const setup = { properties: [begins, ends], views: [] };
const timeline = { until: "ends", step: "month" } as const;
const december = { from: "2026-12-01", to: "2026-12-31" };

describe("which rows a timeline shows", () => {
  const held: Record<string, RowValues> = {
    whole: { begins: "2026-11-20", ends: "2027-01-05" },
    day: { begins: "2026-12-24" },
    backwards: { begins: "2026-12-10", ends: "2026-12-01" },
    older: { begins: "2026-10-01", ends: "2026-10-03" },
    old: { begins: "2026-11-01", ends: "2026-11-30" },
    next: { begins: "2027-01-01" },
    onlyEnds: { ends: "2026-12-05" },
  };
  const rows = Object.keys(held).map((id) => ({ id }));
  const about = { on: begins, valuesOf: (id: string) => held[id]!, stretch: december };

  test("those with a day in it, and it counts the others", () => {
    const { shown, before, after, none } = onTimeline(rows, { ...about, until: ends });
    expect(shown.map(({ row, span }) => [row.id, span.from, span.to])).toEqual([
      ["whole", "2026-11-20", "2027-01-05"],
      ["day", "2026-12-24", "2026-12-24"],
      ["backwards", "2026-12-10", "2026-12-10"],
    ]);
    expect(before).toEqual({ count: 2, nearest: "2026-11-30" });
    expect(after).toEqual({ count: 1, nearest: "2027-01-01" });
    expect(none).toEqual([{ id: "onlyEnds" }]);
  });

  test("without an end each is on the day it begins", () => {
    const { shown } = onTimeline(rows, { ...about, until: null });
    expect(shown.map(({ row }) => row.id)).toEqual(["day", "backwards"]);
  });
});

test("a bar stands where its days are, and says at which end it goes on", () => {
  expect(placeOf({ from: "2026-12-01", to: "2026-12-31" }, december)).toEqual({
    at: 0,
    long: 1,
    isFromBefore: false,
    goesOn: false,
  });
  expect(placeOf({ from: "2026-12-31", to: "2027-02-01" }, december)).toEqual({
    at: 30 / 31,
    long: 1 / 31,
    isFromBefore: false,
    goesOn: true,
  });
});

test("a bar moves whole or by an end, which never passes the other", () => {
  const span = { from: "2026-12-30", to: "2026-12-31" };
  expect(movedBy(span, 2, "all")).toEqual({ from: "2027-01-01", to: "2027-01-02" });
  expect(movedBy(span, -5, "from")).toEqual({ from: "2026-12-25", to: "2026-12-31" });
  expect(movedBy(span, 5, "from")).toEqual({ from: "2026-12-31", to: "2026-12-31" });
  expect(movedBy(span, -5, "to")).toEqual({ from: "2026-12-30", to: "2026-12-30" });
  expect(daysIn(span)).toBe(2);
});

const labels = (...asked: Parameters<typeof ticksOf>) =>
  ticksOf(...asked).map((tick) => tick.label);
test("what stands over a timeline", () => {
  expect(labels(december, "month", false)).toHaveLength(31);
  expect(labels(december, "month", true).filter(Boolean)).toEqual(["1", "8", "15", "22", "29"]);
  const quarter = { from: "2026-10-01", to: "2026-12-31" };
  expect(ticksOf(quarter, "quarter", false)[0]!.day).toBe("2026-10-05");
  // There is no room for "28 Dec" in four days.
  expect(labels(quarter, "quarter", false).at(-1)).toBe("");
  expect(labels({ from: "2026-01-01", to: "2026-12-31" }, "year", true)).toHaveLength(12);
  expect(spanInWords({ from: "2026-12-14", to: "2026-12-16" }, "2026-12-15")).toBe(
    "Yesterday to Tomorrow",
  );
});

test("a timeline goes by the first Date, tells both of its days and says when it lost its end", () => {
  expect(layoutSet(setup, "timeline")).toEqual({ layout: "timeline", on: "begins" });
  const view = { ...plainView, shown: [], layout: "timeline", on: "begins", timeline } as const;
  expect(toldIn(setup, { ...view, shown: [] })).toEqual([begins, ends]);
  const after = { ...setup, properties: [begins, { ...ends, type: "text" as const }] };
  expect(untilOf(after, view)).toBeNull();
  expect(lostFrom({ ...view, shown: [] }, { before: setup, after })).toEqual([
    "no longer ends its rows on Ends",
  ]);
});
