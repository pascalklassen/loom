// What the layouts of a View have in common: some go by one Property, a board's columns,
// a calendar's days and what stands along a chart. Where a View is written as a table, in an export
// and for an agent, its rows come in the order they are drawn in and say that value.

import type {
  DatabaseSetup,
  Property,
  RowValues,
  View,
  ViewLayout,
  ViewPatch,
} from "@loom/contract";
import { columnProperties, columnsFrom, columnsOf } from "./boards.ts";
import { dayProperties, daysFrom, rowsByDay } from "./calendars.ts";
import { groupProperties, groupsFrom, newGroups } from "./groups.ts";
import { hasDays } from "./layout-kinds.ts";
import { shownIn } from "./properties.ts";
import { nested, parentIn, underOf } from "./sub-items.ts";
import { untilOf } from "./timelines.ts";

type Properties = Pick<DatabaseSetup, "properties">;
type GoesBy = Pick<View, "layout" | "by" | "on" | "under" | "timeline">;

/**
 * What to set for a View to have this layout. What it goes by is what the View had for it
 * before, while that is there, or else the first that can be.
 */
export function layoutSet(
  setup: Pick<DatabaseSetup, "properties" | "dueDate">,
  layout: ViewLayout,
  was: Pick<View, "by" | "on"> & Partial<Pick<View, "groups">> = { by: null, on: null },
): Pick<ViewPatch, "layout" | "by" | "on" | "groups"> {
  switch (layout) {
    case "table":
    case "list":
    case "gallery":
    case "feed":
    case "figures":
    case "dashboard":
    case "custom":
      return { layout };
    case "board": {
      const { by } = columnsFrom(setup, was);
      return { layout, by: (by ?? columnProperties(setup)[0])?.id ?? was.by };
    }
    case "calendar":
    case "timeline": {
      const { on } = daysFrom(setup, was);
      return { layout, on: (on ?? dayProperties(setup)[0])?.id ?? was.on };
    }
    case "chart": {
      const { groups = null } = was;
      const [first] = groupProperties(setup);
      const isThere = first === undefined || groupsFrom(setup, { groups }).by !== null;
      return { layout, groups: isThere ? groups : newGroups(first) };
    }
  }
}

/** The Property that says where a row stands in it, where there is one. A chart shows no rows. */
function wentBy(setup: Properties, view: GoesBy): Property | null {
  if (view.layout === "board") return columnsFrom(setup, view).by;
  if (hasDays(view.layout)) return daysFrom(setup, view).on;
  return null;
}

/**
 * Those a View says something of, where its rows stand in a table: what it shows, and
 * also what its layout goes by, as a card stands in the column of its value, a row on its
 * day and a sub-item under its row.
 */
export function toldIn(setup: Properties, view: GoesBy & Pick<View, "shown">): Property[] {
  const until = view.layout === "timeline" ? untilOf(setup, view) : null;
  const shown = shownIn(setup, view);
  const first = [wentBy(setup, view), until, underOf(setup, view)].flatMap((each) =>
    each && !shown.includes(each) ? each : [],
  );
  return [...new Set(first), ...shown];
}

/**
 * The rows that fit a View, as they are met in it: column by column, day by day and last
 * those without one, or each followed by its sub-items.
 */
export function rowsAsDrawn<Row extends { id: string }>(
  rows: readonly Row[],
  {
    setup,
    view,
    valuesOf,
  }: { setup: Properties; view: GoesBy; valuesOf: (rowId: string) => RowValues },
): readonly Row[] {
  const under = underOf(setup, view);
  if (under) {
    const parentOf = (rowId: string) => parentIn(under, valuesOf(rowId));
    return nested(rows, { parentOf }).map(({ row }) => row);
  }
  const by = wentBy(setup, view);
  // A timeline has a line for each, in the View's order.
  if (!by || view.layout === "timeline") return rows;
  if (view.layout === "board") {
    return columnsOf(rows, { by, valuesOf }).flatMap((column) => column.rows);
  }
  const { days, none } = rowsByDay(rows, { on: by, valuesOf });
  const inOrder = [...days].toSorted(([a], [b]) => (a < b ? -1 : 1));
  return [...inOrder.flatMap(([, each]) => each), ...none];
}
