// The cells of a table that are picked together: a rectangle from the one the person is at
// to another. There is one in the window at most. Each cell looks up its own part in it, so
// that a table draws only the cells anew that come and go.

import { create } from "zustand";

/** A cell, by its row and its Property; that of the titles is `titleColumn`. */
export interface CellAt {
  row: string;
  column: string;
}

export interface CellRange {
  viewId: string;
  /** The one the person is at, which has the focus. */
  from: CellAt;
  /** The one at the other end. */
  to: CellAt;
  /** All between the two, in the order they stand. */
  rows: readonly string[];
  columns: readonly string[];
}

export const useCellRange = create<{
  range: CellRange | null;
  /** The pointer is still held down. */
  isDrawn: boolean;
}>(() => ({ range: null, isDrawn: false }));

/** The rows and columns of a table, in the order they stand. */
export interface CellsInOrder {
  rows: readonly string[];
  columns: readonly string[];
}

const between = (
  all: readonly string[],
  one: string,
  other: string,
  most = Infinity,
): string[] | null => {
  const [at, to] = [all.indexOf(one), all.indexOf(other)];
  if (at === -1 || to === -1) return null;
  if (at <= to) return all.slice(at, Math.min(to + 1, at + most));
  return all.slice(Math.max(to, at - most + 1), at + 1);
};

/** All from one cell to the other, or null where one of them is gone. No more than so many rows. */
export function rangeOf(
  viewId: string,
  { rows, columns }: CellsInOrder,
  { from, to }: Pick<CellRange, "from" | "to">,
  mostRows: number,
): CellRange | null {
  const its = {
    rows: between(rows, from.row, to.row, mostRows),
    columns: between(columns, from.column, to.column),
  };
  if (!its.rows || !its.columns) return null;
  const row = from.row === its.rows[0] ? its.rows.at(-1)! : its.rows[0]!;
  return { viewId, from, to: { row, column: to.column }, rows: its.rows, columns: its.columns };
}

/** The cell so many steps on, or at the end of all there are; null where there is none. */
export function cellBeside(
  { rows, columns }: CellsInOrder,
  { row, column }: CellAt,
  [across, down]: readonly [number, number],
  toEnd: boolean,
): CellAt | null {
  const next = (all: readonly string[], id: string, by: number) => {
    if (by === 0) return id;
    return toEnd ? all.at(by > 0 ? -1 : 0) : all[all.indexOf(id) + by];
  };
  const to = { row: next(rows, row, down), column: next(columns, column, across) };
  if (to.row === undefined || to.column === undefined) return null;
  return to.row === row && to.column === column ? null : (to as CellAt);
}

/** Which edges of the range a cell stands at, or undefined outside it. */
export function edgesIn(
  range: CellRange | null,
  viewId: string,
  { row, column }: CellAt,
): string | undefined {
  if (range?.viewId !== viewId) return undefined;
  if (!range.rows.includes(row) || !range.columns.includes(column)) return undefined;
  return [
    range.rows[0] === row && "top",
    range.columns.at(-1) === column && "right",
    range.rows.at(-1) === row && "bottom",
    range.columns[0] === column && "left",
  ]
    .filter(Boolean)
    .join(" ");
}
