// A View as a chart, as tables of input and answer. Today is Monday, 28 December 2026.

import type { Property, RowValues, View } from "@loom/contract";
import { describe, expect, test } from "vitest";
import {
  chartAsTable,
  chartOf,
  chartScale,
  failedInChart,
  layoutSet,
  newView,
  setupInWords,
  shareInWords,
  stepOnAxis,
  tickInWords,
  viewInWords,
  type Failure,
} from "./index.ts";

const today = "2026-12-28";

const property = (id: string, type: Property["type"], more: Partial<Property> = {}): Property => ({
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
    property("size", "choice", { options: options("Small", "Middling", "Large") }),
    property("done", "date"),
    property("hours", "number"),
    property("breaks", "number"),
    property("cost", "number", { look: "euro" }),
    property("tools", "number"),
    property("rain", "number"),
    property("rate", "formula", { gives: "number" } as Partial<Property>),
    property("dug", "checkbox"),
  ],
  views: [],
};

const drawn = (
  held: Record<string, RowValues>,
  asked: Partial<View>,
  failures: Record<string, Failure> = {},
) => {
  const view = newView({ name: "Hours", shown: [], layout: "chart", ...asked }, 0, "v");
  const rows = Object.keys(held).map((id) => ({ id }));
  return chartOf(rows, {
    setup,
    view,
    today,
    valuesOf: (id) => held[id]!,
    failureOf: (id) => failures[id],
  });
};
const by = (id: string, step?: "day" | "week" | "month" | "year") => ({
  property: id,
  ...(step ? { step } : {}),
});
const sum = (id: string) => ({ property: id, total: "sum" as const });
const lines = (...of: Parameters<typeof drawn>) => chartAsTable(drawn(...of)!).lines;

const jobs = {
  dig: { size: "Large", done: "2026-10-05", hours: 6, breaks: 2, cost: 12 },
  rake: { size: "Small", done: "2026-10-20", hours: 1.5, breaks: 0, cost: 3 },
  fence: { size: "Large", done: "2027-01-08", hours: 9, breaks: 3, cost: 80 },
  sow: { done: "2027-01-02", hours: 0.5 },
};

describe("what stands along it", () => {
  test("every month between the first and the last is there", () => {
    expect(lines(jobs, { groups: by("done"), totals: [sum("hours")] })).toEqual([
      ["October 2026", "7.5"],
      ["November 2026", "0"],
      ["December 2026", "0"],
      ["January 2027", "9.5"],
    ]);
  });

  test("a month without rows is a gap in a line", () => {
    const chart = drawn(jobs, {
      groups: by("done"),
      totals: [sum("hours")],
      chart: { kind: "line", running: false },
    })!;
    expect(chart.places.map(({ points }) => points[0]!.value)).toEqual([7.5, null, null, 9.5]);
    expect(chartAsTable(chart).lines[1]).toEqual(["November 2026", "–"]);
  });

  test("a running total goes on over such a month", () => {
    const chart = { kind: "line", running: true } as const;
    const shown = lines(jobs, { groups: by("done"), totals: [sum("hours")], chart });
    expect(shown.map(([, hours]) => hours)).toEqual(["7.5", "7.5", "7.5", "17"]);
  });

  test("a running average is that of all rows so far", () => {
    const chart = { kind: "bars", running: true } as const;
    const totals = [{ property: "hours", total: "average" as const }];
    expect(lines(jobs, { groups: by("done"), totals, chart }).at(-1)).toEqual([
      "January 2027",
      "4.25",
    ]);
  });

  test("the values of a Choice stand in the person's order, and those without one last", () => {
    expect(lines(jobs, { groups: by("size") })).toEqual([
      ["Small", "1"],
      ["Large", "2"],
      ["No Size", "1"],
    ]);
  });

  test("a row without a day is told of, not drawn", () => {
    const chart = drawn({ ...jobs, plan: { hours: 2 } }, { groups: by("done") })!;
    expect(chart.notes).toEqual(["1 row has no Done and isn't drawn."]);
    expect(chart.places.flatMap(({ rows }) => rows)).toHaveLength(4);
  });

  test("a chart of too many days goes by longer steps, and says so", () => {
    const chart = drawn(
      { a: { done: "2016-01-01" }, b: { done: "2026-01-01" } },
      { groups: by("done", "day") },
    )!;
    expect(chart.from.step).toBe("month");
    expect(chart.places).toHaveLength(121);
    expect(chart.notes).toEqual(["There are too many days to draw each, so it goes by the month."]);
  });

  test("a year far away doesn't draw all that lie between", () => {
    const chart = drawn(
      { a: { done: "0026-01-01" }, b: { done: "2026-01-01" } },
      { groups: by("done", "month") },
    )!;
    expect(chart.places).toHaveLength(2);
  });

  test("without a group there is no chart, and without rows there is nothing in it", () => {
    expect(drawn(jobs, {})).toBeNull();
    expect(drawn({}, { groups: by("done") })!.places).toEqual([]);
  });
});

describe("what is drawn", () => {
  test("numbers of one kind alone, and four at most", () => {
    const some = drawn(jobs, {
      groups: by("size"),
      totals: [sum("hours"), sum("cost"), { property: "done", total: "latest" }, sum("breaks")],
    })!;
    expect(some.series.map(({ property: of }) => of?.id)).toEqual(["hours", "breaks"]);
    expect(some.notes).toEqual([
      "Cost isn't drawn, as its numbers are of another kind than Hours.",
      "Latest Done isn't drawn, as it is a day.",
    ]);
    const five = ["hours", "breaks", "tools", "rain", "rate"].map(sum);
    const many = drawn(jobs, { groups: by("size"), totals: five })!;
    expect(many.series).toHaveLength(4);
    expect(many.notes).toEqual(["Only the first 4 totals are drawn."]);
  });

  test("nothing where all of its totals are days", () => {
    const totals = [{ property: "done", total: "latest" as const }];
    const chart = drawn(jobs, { groups: by("size"), totals })!;
    expect(chart).toMatchObject({
      places: [],
      refused: "Latest Done is a day, and a chart draws numbers.",
    });
  });

  test("nor words, which a total of values is", () => {
    const totals = [{ property: "size", total: "values" as const }];
    const alone = drawn(jobs, { groups: by("size"), totals })!;
    expect(alone.refused).toBe("Size is words, and a chart draws numbers.");
    const beside = drawn(jobs, { groups: by("size"), totals: [sum("hours"), ...totals] })!;
    expect(beside.notes).toEqual(["Size isn't drawn, as it is words."]);
  });

  test("what can't be worked out is a gap that says why", () => {
    const failure = { error: "#DIV/0!", why: "It divides by zero." };
    const chart = drawn(jobs, { groups: by("size"), totals: [sum("rate")] }, { dig: failure })!;
    expect(chart.places[1]!.points[0]).toMatchObject({ value: null, words: "#DIV/0!" });
    expect(failedInChart(chart)).toEqual({
      waits: false,
      note: "Rate can't be worked out for Large: It divides by zero.",
    });
  });
});

describe("parts of a whole", () => {
  const parts = { kind: "parts", running: true } as const;

  test("the largest comes first, with its share, and no month is made up", () => {
    const chart = drawn(jobs, { groups: by("done"), totals: [sum("hours")], chart: parts })!;
    expect(chartAsTable(chart)).toEqual({
      head: ["Month", "Hours", "Share"],
      lines: [
        ["January 2027", "9.5", "56%"],
        ["October 2026", "7.5", "44%"],
      ],
    });
    expect(chart.running).toBe(false);
  });

  test.each<[string, Record<string, RowValues>, Partial<View>, string]>([
    [
      "a part below zero",
      { a: { size: "Small", hours: 5 }, b: { size: "Large", hours: -2 } },
      { totals: [sum("hours")] },
      "Large comes to -2, and a whole has no part below zero.",
    ],
    [
      "a whole of nothing",
      { a: { size: "Small", hours: 0 } },
      { totals: [sum("hours")] },
      "Hours comes to 0 everywhere, so there is no whole to divide.",
    ],
    [
      "an average",
      jobs,
      { totals: [{ property: "hours", total: "average" }] },
      "Average Hours doesn't add up to a whole: only a sum or a count does.",
    ],
  ])("%s is refused", (_, held, asked, why) => {
    expect(drawn(held, { groups: by("size"), chart: parts, ...asked })!.refused).toBe(why);
  });

  test("one total is drawn, the first that adds up", () => {
    const totals = [{ property: "hours", total: "average" as const }, sum("cost")];
    const chart = drawn(jobs, { groups: by("size"), totals, chart: parts })!;
    expect(chart.series).toMatchObject([{ total: "sum" }]);
    expect(chart.notes).toEqual(["Parts are those of one total, here of Cost."]);
  });

  test("a share is said in whole percents", () => {
    expect([0, 0.004, 0.42, 1].map(shareInWords)).toEqual(["0%", "<1%", "42%", "100%"]);
  });
});

const ticksOf = (values: number[], kind: "bars" | "line" = "bars", whole = false) =>
  chartScale(values, { kind, whole }).ticks;
const costs = (look?: Property["look"]) => ({
  property: property("cost", "number", look ? { look } : {}),
  total: "sum" as const,
});

const said = (values: number[], look?: Property["look"]) => {
  const scale = chartScale(values, { kind: "bars" });
  return scale.ticks.map((tick) => tickInWords(tick, costs(look), scale));
};

describe("the scale", () => {
  test.each<[string, readonly number[], readonly number[]]>([
    ["from zero to a round number", ticksOf([3, 17]), [0, 5, 10, 15, 20]],
    ["below zero", ticksOf([-4, 9]), [-5, 0, 5, 10]],
    ["all below zero", ticksOf([-40, -9]), [-40, -30, -20, -10, 0].map((each) => each + 0)],
    ["small numbers", ticksOf([0.1, 0.3]), [0, 0.1, 0.2, 0.3]],
    ["none and a half of a row", ticksOf([9], "bars", true), [0, 5, 10]],
    ["no half rows", ticksOf([1, 2], "bars", true), [0, 1, 2]],
    ["nothing but zero", ticksOf([0]), [0, 1]],
    ["nothing at all", ticksOf([]), [0, 1]],
    ["a line far from zero", ticksOf([9500, 9900], "line"), [9500, 9600, 9700, 9800, 9900]],
    ["a line near zero", ticksOf([100, 900], "line"), [0, 250, 500, 750, 1000]],
    ["a flat line", ticksOf([50, 50], "line"), [0, 20, 40, 60]],
  ])("%s", (_, ticks, expected) => {
    expect(ticks).toEqual(expected);
  });

  test("its numbers are as short as they can be", () => {
    expect(said([300], "euro")).toEqual(["€0", "€100", "€200", "€300"]);
    expect(said([0.4], "percent")).toEqual(["0%", "10%", "20%", "30%", "40%"]);
    expect(said([50_000], "pound").at(-1)).toBe("£60K");
  });
});

test("a step under it is short, with what it lies within", () => {
  expect(stepOnAxis("2026-12-28", "day")).toEqual({ name: "28", within: "Dec 2026" });
  expect(stepOnAxis("2026-12-28", "week")).toEqual({ name: "28 Dec", within: "2026" });
  expect(stepOnAxis("2026-12-01", "month")).toEqual({ name: "Dec", within: "2026" });
  expect(stepOnAxis("2026-10-01", "quarter")).toEqual({ name: "Q4", within: "2026" });
  expect(stepOnAxis("2026-01-01", "year")).toEqual({ name: "2026", within: "" });
});

test("a new chart goes by the first Property that can, or by what the table is grouped by", () => {
  expect(layoutSet(setup, "chart")).toEqual({ layout: "chart", groups: { property: "size" } });
  const groups = { property: "done", step: "year" as const };
  expect(layoutSet(setup, "chart", { by: null, on: null, groups })).toMatchObject({ groups });
  expect(layoutSet({ properties: [] }, "chart")).toEqual({ layout: "chart", groups: null });
});

test("a chart in words", () => {
  const chart = { kind: "line", running: true } as const;
  const view = newView(
    { name: "Hours", shown: [], layout: "chart", chart, groups: by("done") },
    0,
    "v",
  );
  expect(viewInWords(setup, view)).toMatchObject({
    layout: "Chart: line by the month of Done, added up",
    shown: "Only the title; totals: Count",
  });
  const told = { of: "view", field: "chart", to: chart, before: chart } as const;
  expect(setupInWords(told, { view: "Hours", titleOf: String })).toBe(
    "“Hours” draws a line, each added to those before it",
  );
});
