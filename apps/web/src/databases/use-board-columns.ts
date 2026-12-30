// The columns of a board with the cards that show in each: ten at first. Which of them
// are folded is the View's own; which one shows where there is room for one only is
// this window's.

import {
  noValueColumn,
  type Page,
  type Property,
  type RowValues,
  type StoredValue,
  type View,
} from "@loom/contract";
import {
  columnName,
  columnsOf,
  valueInColumn,
  type BoardColumn,
  type NamedGroup,
} from "@loom/databases";
import { useShownRows } from "./shown-rows.ts";

/** How many cards of a column show at first, and how many more each time. */
export const cardsAtOnce = 10;

/** Whose number of cards shows (`useShownRows`). */
export const cardsOf = (viewId: string, column: string) => `${viewId}:${column}`;

export interface ShownColumn extends BoardColumn<Page> {
  name: string;
  /** What a card in it holds; undefined where none can be put. */
  value: StoredValue | null | undefined;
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
  /** All a card can be put into: the one without a value shows only once there is a card in it. */
  into: NamedGroup[];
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
  if (!by) return { all: [], picked: undefined, into: [] };
  const all = columnsOf(rows, { by, valuesOf, withNone }).map((column): ShownColumn => {
    const first = most[cardsOf(view.id, column.id)] ?? cardsAtOnce;
    const shows = ({ id }: Page, index: number) => index < first || id === staying;
    return {
      ...column,
      name: columnName(by, column),
      // A Task always has a status, so none is moved to where there is none.
      value: by.type === "status" && !column.option ? undefined : valueInColumn(column.id),
      isFolded: view.folded.includes(column.id),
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
  const none: NamedGroup[] = all.some(({ id }) => id === noValueColumn)
    ? []
    : [
        {
          id: noValueColumn,
          name: columnName(by, { option: null }),
          value: by.type === "status" ? undefined : null,
        },
      ];
  return { all, picked, into: [...all, ...none].filter(({ value }) => value !== undefined) };
}
