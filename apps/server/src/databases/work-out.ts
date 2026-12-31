// A Database's Formulas worked out from what loom.db holds, for whoever has it at hand.

import type { DatabaseSetup, Day, RowValues } from "@loom/contract";
import { workedOut, type NamedDatabase, type PageLooked, type WorkedOut } from "@loom/databases";
import { momentAt } from "../today.ts";
import { everyDatabase, setupOf, valuesOf, valuesOfRows, type Reader } from "./database-table.ts";

/** What one Database's Formulas are worked out with. */
export interface WorkedWith {
  databaseId: string;
  /** Every Database there is, this one too; those of loom.db without it. */
  all?: readonly NamedDatabase[];
  /** Every Page but those in the Trash. */
  pages: () => Iterable<PageLooked>;
  today: Day;
  sees?: (pageId: string) => boolean;
  /** What its rows hold, when that is at hand (`valuesOfRows`). */
  held?: ReadonlyMap<string, RowValues> | undefined;
  /** What a row holds that isn't kept yet. */
  heldBy?: (rowId: string) => RowValues | undefined;
}

/** Null when there is no such Database. */
export function workedOutIn(
  db: Reader,
  { databaseId, all = everyDatabase(db), held, heldBy, ...looked }: WorkedWith,
): WorkedOut<DatabaseSetup> | null {
  const setup = setupOf(db, databaseId);
  const own = all.find(({ id }) => id === databaseId);
  if (!setup || !own) return null;
  const rowsOf = new Map(held && [[databaseId, held]]);
  const heldIn = (of: string) => {
    const rows = rowsOf.get(of) ?? heldInRows(db, of);
    rowsOf.set(of, rows);
    return rows;
  };
  return workedOut({
    ...own,
    ...looked,
    momentAt,
    setup,
    others: all.filter(({ id }) => id !== databaseId),
    valuesOf: (rowId, of) =>
      heldBy?.(rowId) ??
      (of === databaseId && !held ? valuesOf(db, rowId) : (heldIn(of).get(rowId) ?? {})),
  });
}

/** What every row of a Database holds that holds anything. */
export const heldInRows = (db: Reader, databaseId: string): Map<string, RowValues> =>
  new Map(valuesOfRows(db, databaseId).map(({ page, values }) => [page, values]));
