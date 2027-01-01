// The rows of a View as they are gone through one after the other, from where one is open
// beside it: in the order they stand there, without those that are folded away. Each layout
// names the way its rows go (layout.ts).

import { firstDay, type Day, type Page, type Property, type RowValues } from "@loom/contract";
import { cardsOf } from "./use-board-columns.ts";
import type { Nest } from "./use-sub-items.ts";

/** A column of a board, or a Group. */
interface Part {
  id: string;
  isFolded: boolean;
  rows: readonly Page[];
  /** The same as they are drawn, where that is another order. */
  drawn?: readonly Page[];
  /** The ids of those that don't show. */
  hidden: readonly string[];
}

export interface StandingRows {
  viewId: string;
  /** All that stand in it. */
  listed: readonly Page[];
  /** The same as they are drawn, where they stand in no Groups: sub-items under their rows. */
  standing: readonly Page[];
  /** How many of those show. */
  most: number;
  /** Puts sub-items under their rows; null where the View shows none. */
  nest: Nest | null;
  /** Its Groups or its columns; null where it has none. */
  parts: readonly Part[] | null;
  /** The one column there is room for; undefined where all of them show. */
  only: Part | undefined;
  /** The Property that gives its days. */
  on: Property | null;
  valuesOf: (rowId: string) => RowValues;
}

/** What has a row drawn: that many of these (`useShownRows`), or another day. */
export type ToShow = { of: string; most: number } | { day: Day };

export interface WayThrough {
  order: (rows: StandingRows) => string[];
  /** For a row that stands after those that show, or in another month; null for one that needs nothing. */
  toShow: (rowId: string, rows: StandingRows) => ToShow | null;
}

const ids = (rows: readonly Page[]) => rows.map(({ id }) => id);

/** The day a row stands on, if any. */
const dayOf = ({ id }: Page, { on, valuesOf }: StandingRows): Day | null =>
  on && firstDay(valuesOf(id)[on.id]);

/** It shows no rows of its own: a dashboard's are in its tiles. */
export const withoutRows: WayThrough = { order: () => [], toShow: () => null };

/** One after the other, in the View's own order. */
export const inARow: WayThrough = {
  order: ({ listed, nest }) => ids(nest ? nest(listed).map(({ row }) => row) : listed),
  toShow: (rowId, { viewId, standing, most }) => {
    const at = ids(standing).indexOf(rowId);
    return at >= most ? { of: viewId, most: at + 1 } : null;
  },
};

/** Column by column or Group by Group, where it has any. */
export const partByPart: WayThrough = {
  order: (rows) => {
    const { parts, only, nest } = rows;
    if (!parts) return inARow.order(rows);
    if (only) return ids(only.rows);
    return parts
      .filter(({ isFolded }) => !isFolded)
      .flatMap((part) => ids(nest ? nest(part.rows).map(({ row }) => row) : part.rows));
  },
  toShow: (rowId, rows) => {
    const { parts, viewId } = rows;
    if (!parts) return inARow.toShow(rowId, rows);
    const part = parts.find(({ hidden }) => hidden.includes(rowId));
    if (!part) return null;
    const most = ids(part.drawn ?? part.rows).indexOf(rowId) + 1;
    return { of: cardsOf(viewId, part.id), most };
  },
};

const toDay: WayThrough["toShow"] = (rowId, rows) => {
  if (!rows.on) return inARow.toShow(rowId, rows);
  const row = rows.listed.find(({ id }) => id === rowId);
  const day = row ? dayOf(row, rows) : null;
  return day === null ? null : { day };
};

/** Day by day, and then those without one, which are listed under the month. */
export const dayByDay: WayThrough = {
  order: (rows) => {
    if (!rows.on) return inARow.order(rows);
    const byDay = Map.groupBy(rows.listed, (row) => dayOf(row, rows));
    const days = [...byDay.keys()].filter((day) => day !== null).toSorted();
    return ids([...days, null].flatMap((day) => byDay.get(day) ?? []));
  },
  toShow: toDay,
};

/** In the View's own order, as the lines of a timeline stand; those without a day under them. */
export const lineByLine: WayThrough = {
  order: (rows) => {
    if (!rows.on) return inARow.order(rows);
    const [placed, none] = [true, false].map((has) =>
      rows.listed.filter((row) => (dayOf(row, rows) !== null) === has),
    );
    return ids([...placed!, ...none!]);
  },
  toShow: toDay,
};
