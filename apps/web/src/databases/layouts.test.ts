// @vitest-environment happy-dom
// Where each layout has a place for its rows, and for the one that New makes.

import { viewLayouts, type View, type ViewLayout } from "@loom/contract";
import type { GivenValues } from "@loom/databases";
import { expect, test } from "vitest";
import { jobs, nine, picked, setupOf, storyDay } from "./database-samples.ts";
import { layouts } from "./layouts.ts";
import type { RowsOfView } from "./use-view-rows.ts";

const size = picked.size;
const small = size.options![0]!.id;
const setup = setupOf([...nine, size]);
const viewOf = (layout: ViewLayout, more: Partial<View> = {}): View => ({
  ...setup.views[0]!,
  layout,
  ...more,
});
const standsOf = (view: View) => layouts[view.layout].stands({ setup, view, pages: [] });

/** The place New has with these values, in a View whose rows don't matter for it. */
const placeOf = (
  view: View,
  values: GivenValues,
  { narrow = false, showing }: { narrow?: boolean; showing?: string } = {},
) =>
  layouts[view.layout].placeOfNew?.(values, {
    view,
    stands: standsOf(view),
    today: storyDay,
    narrow,
    rows: {
      columns: { all: [], into: [], picked: showing && { id: showing } },
    } as unknown as RowsOfView,
  });

test("a layout that goes by nothing always has a place for its rows, or never", () => {
  const laidOut = viewLayouts.filter((layout) => standsOf(viewOf(layout)).isLaidOut);
  expect(laidOut.toSorted()).toEqual(["feed", "gallery", "list", "table"]);
});

test("a board, a calendar and a timeline have one with a Property to go by", () => {
  expect(standsOf(viewOf("board", { by: size.id }))).toMatchObject({
    isLaidOut: true,
    columns: size,
  });
  for (const layout of ["calendar", "timeline"] as const) {
    const view = viewOf(layout, { on: jobs.due.id });
    expect(standsOf(view)).toMatchObject({ isLaidOut: true, on: jobs.due });
  }
  // A number gives no day, and makes no columns.
  expect(standsOf(viewOf("calendar", { on: jobs.hours.id })).isLaidOut).toBe(false);
  expect(standsOf(viewOf("board", { by: jobs.hours.id })).isLaidOut).toBe(false);
});

test("what a View was set up with for another layout says nothing", () => {
  const all = { by: size.id, on: jobs.due.id, groups: { property: size.id }, under: null };
  expect(standsOf(viewOf("gallery", all))).toMatchObject({
    groups: null,
    columns: null,
    on: null,
    asks: null,
  });
  expect(standsOf(viewOf("table", all))).toMatchObject({ columns: null, on: null });
});

test("New puts a row in the Group and the column of what it holds", () => {
  const grouped = viewOf("table", { groups: { property: size.id } });
  expect(placeOf(grouped, { [size.id]: small })).toEqual({ column: small });
  expect(placeOf(viewOf("list"), { [size.id]: small })).toEqual({});
  const board = viewOf("board", { by: size.id });
  expect(placeOf(board, { [size.id]: small })).toEqual({ column: small, staysFolded: false });
});

test("where one column shows, New puts it there and folds none open", () => {
  const board = viewOf("board", { by: size.id });
  expect(placeOf(board, { [size.id]: small }, { narrow: true, showing: "other" })).toEqual({
    column: "other",
    staysFolded: true,
  });
});

test("New puts a row on the day it holds, or else on today", () => {
  for (const layout of ["calendar", "timeline"] as const) {
    const view = viewOf(layout, { on: jobs.due.id });
    expect(placeOf(view, { [jobs.due.id]: "2026-12-20" })).toEqual({ day: "2026-12-20" });
    expect(placeOf(view, {})).toEqual({ day: storyDay });
  }
});
