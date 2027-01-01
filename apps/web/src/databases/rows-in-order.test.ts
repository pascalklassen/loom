// @vitest-environment happy-dom
// How the rows of a View are gone through, and what has one drawn that doesn't show.

import type { Page, RowValues } from "@loom/contract";
import { nested } from "@loom/databases";
import { expect, test } from "vitest";
import { samplePage } from "../pages/page-samples.ts";
import { jobs } from "./database-samples.ts";
import {
  dayByDay,
  inARow,
  lineByLine,
  partByPart,
  withoutRows,
  type StandingRows,
} from "./rows-in-order.ts";

const row = (id: string): Page => samplePage(id, id, 1);
const [a, b, c, d] = ["a", "b", "c", "d"].map(row) as [Page, Page, Page, Page];

const standing = (more: Partial<StandingRows> = {}): StandingRows => ({
  viewId: "view",
  listed: [a, b, c, d],
  standing: more.listed ?? [a, b, c, d],
  most: 2,
  nest: null,
  parts: null,
  only: undefined,
  on: null,
  valuesOf: () => ({}),
  ...more,
});
const part = (id: string, rows: Page[], more: { isFolded?: boolean; hidden?: string[] } = {}) => ({
  id,
  rows,
  isFolded: false,
  hidden: [],
  ...more,
});
/** `d` stands under `a`. */
const nest = (rows: readonly Page[]) =>
  nested(rows, { parentOf: (id) => (id === "d" ? "a" : null), isFolded: () => false });

const due: Record<string, RowValues> = {
  a: { [jobs.due.id]: "2026-12-20" },
  c: { [jobs.due.id]: "2026-12-10" },
  d: { [jobs.due.id]: "2026-12-20" },
};
const onDays = standing({ on: jobs.due, valuesOf: (id) => due[id] ?? {} });

test("a layout without rows has none to go through", () => {
  expect(withoutRows.order(standing())).toEqual([]);
  expect(withoutRows.toShow("d", standing())).toBeNull();
});

test("rows in a row go in the View's order, each followed by its sub-items", () => {
  expect(inARow.order(standing())).toEqual(["a", "b", "c", "d"]);
  expect(inARow.order(standing({ nest }))).toEqual(["a", "d", "b", "c"]);
});

test("one after those that show has as many drawn as it takes", () => {
  expect(inARow.toShow("b", standing())).toBeNull();
  expect(inARow.toShow("d", standing())).toEqual({ of: "view", most: 4 });
  expect(inARow.toShow("d", standing({ standing: [a, d, b, c] }))).toBeNull();
  expect(inARow.toShow("gone", standing())).toBeNull();
});

test("Groups and columns go one after the other, without those that are folded", () => {
  const parts = [part("x", [c]), part("y", [a], { isFolded: true }), part("z", [b, d])];
  expect(partByPart.order(standing({ parts }))).toEqual(["c", "b", "d"]);
  const inOne = [part("x", [b, a, d])];
  expect(partByPart.order(standing({ parts: inOne, nest }))).toEqual(["b", "a", "d"]);
});

test("where there is room for one column, its cards are all there are", () => {
  const parts = [part("x", [c]), part("y", [a, b], { isFolded: true })];
  expect(partByPart.order(standing({ parts, only: parts[1] }))).toEqual(["a", "b"]);
});

test("one that a column doesn't show has more of that column drawn", () => {
  const parts = [part("x", [a]), part("y", [b, c, d], { hidden: ["d"] })];
  expect(partByPart.toShow("d", standing({ parts }))).toEqual({ of: "view:y", most: 3 });
  expect(partByPart.toShow("c", standing({ parts }))).toBeNull();
  // As they are drawn, which is another order where there are sub-items.
  const drawn = [{ ...part("y", [a, b, d], { hidden: ["d"] }), drawn: [a, d, b] }];
  expect(partByPart.toShow("d", standing({ parts: drawn }))).toEqual({ of: "view:y", most: 2 });
});

test("without Groups or columns they go in a row", () => {
  expect(partByPart.order(standing())).toEqual(["a", "b", "c", "d"]);
  expect(partByPart.toShow("d", standing())).toEqual({ of: "view", most: 4 });
});

test("a calendar goes from day to day, and then to those without one", () => {
  expect(dayByDay.order(onDays)).toEqual(["c", "a", "d", "b"]);
});

test("a timeline goes line by line, and then to those without a day", () => {
  expect(lineByLine.order(onDays)).toEqual(["a", "c", "d", "b"]);
});

test("one on another day has that day drawn", () => {
  for (const way of [dayByDay, lineByLine]) {
    expect(way.toShow("c", onDays)).toEqual({ day: "2026-12-10" });
    expect(way.toShow("b", onDays)).toBeNull();
    expect(way.toShow("gone", onDays)).toBeNull();
  }
});
