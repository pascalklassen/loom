// The columns of a board with the cards that show in each: ten at first. Which of them
// are folded is the View's own; which one shows where there is room for one only is
// this window's.

import type { Page, Property, RowValues, View } from "@loom/contract";
import { columnName, columnsOf, type BoardColumn } from "@loom/databases";
import { useShownRows } from "./shown-rows.ts";

/** How many cards of a column show at first, and how many more each time. */
export const cardsAtOnce = 10;

/** Whose number of cards shows (`useShownRows`). */
export const cardsOf = (viewId: string, column: string) => `${viewId}:${column}`;

export interface ShownColumn extends BoardColumn<Page> {
  name: string;
  isFolded: boolean;
  /** Its cards that show. */
  shown: Page[];
  /** The ids of the others. */
  hidden: string[];
}

export interface BoardColumns {
  all: ShownColumn[];
  /** The one that shows where there is room for one only: the one picked, or the first with cards. */
  picked: ShownColumn | undefined;
}

export function useBoardColumns({
  view,
  by,
  rows,
  valuesOf,
  withNone,
  staying,
}: {
  view: View;
  /** Null where the View has no columns. */
  by: Property | null;
  /** All that fit the View, in its order. */
  rows: readonly Page[];
  valuesOf: (rowId: string) => RowValues;
  /** Has the column for rows without a value also while there are none. */
  withNone: boolean;
  /** The row the person is at: it shows, however many are over it. */
  staying: string | undefined;
}): BoardColumns {
  const most = useShownRows((state) => state.most);
  const asked = useShownRows((state) => state.column[view.id]);
  if (!by) return { all: [], picked: undefined };
  const all = columnsOf(rows, { by, valuesOf, withNone }).map((column): ShownColumn => {
    const first = most[cardsOf(view.id, column.id)] ?? cardsAtOnce;
    const shows = ({ id }: Page, index: number) => index < first || id === staying;
    return {
      ...column,
      name: columnName(by, column),
      isFolded: (view.folded as string[]).includes(column.id),
      shown: column.rows.filter(shows),
      hidden: column.rows.flatMap((row, index) => (shows(row, index) ? [] : [row.id])),
    };
  });
  const open = all.filter(({ isFolded }) => !isFolded);
  const picked =
    all.find(({ id }) => id === asked) ??
    open.find((column) => column.rows.length > 0) ??
    open[0] ??
    all[0];
  return { all, picked };
}
