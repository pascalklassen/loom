// Which Database keeps the daily notes, and which note a day has. That a day has at most
// one is kept in `Pages`, whatever makes, changes, moves or restores a row: it asks here.

import { isTemplate, type Page, type StoredValue } from "@loom/contract";
import { dayInWords } from "@loom/databases";
import type { WriteTransaction } from "../db/database.ts";
import { PageError } from "../pages/page-error.ts";
import { pageInTrash } from "../trash/trash-table.ts";

type Reader = Pick<WriteTransaction, "get">;

export interface KeptIn {
  databaseId: string;
  /** Its Property that says which day a note is for. */
  dayProperty: string;
}

/**
 * The Database that keeps the daily notes, also while it is in the Trash. None does while
 * it is in a Template, or in a Workspace, which closes some day.
 */
export function dailyDatabase(db: Reader): KeptIn | undefined {
  return db.get<KeptIn>(`${markedOne}
    JOIN pages ON pages.id = database_id WHERE template IS NULL AND workspace_id IS NULL`);
}

/**
 * The same wherever it is. Moved back out it keeps them again, unless another one does by
 * then, so its days follow the rules meanwhile.
 */
const markedDatabase = (db: Reader): KeptIn | undefined => db.get<KeptIn>(markedOne);

const markedOne = "SELECT database_id AS databaseId, day_property AS dayProperty FROM daily_notes";

/** Has this Database keep them from now on, instead of any other. */
export function keepDailyNotesIn(tx: WriteTransaction, { databaseId, dayProperty }: KeptIn): void {
  tx.run(
    `INSERT INTO daily_notes (one, database_id, day_property) VALUES (1, ?, ?)
     ON CONFLICT (one) DO UPDATE
     SET database_id = excluded.database_id, day_property = excluded.day_property`,
    databaseId,
    dayProperty,
  );
}

/** The note of a day, but for `besides`; undefined when there is none, or it is in the Trash. A Template is none. */
export function noteOf(
  db: Reader,
  day: StoredValue,
  besides: string | null = null,
): string | undefined {
  return db.get<{ id: string }>(
    `SELECT pages.id FROM daily_notes
     JOIN property_values ON property_id = day_property AND value = ?
     JOIN pages ON pages.id = page_id AND parent_id = database_id
     WHERE pages.id IS NOT ? AND pages.template IS NOT pages.id AND NOT ${pageInTrash}`,
    JSON.stringify(day),
    besides,
  )?.id;
}

/**
 * Whether a row can't have a value, since it is the day of another note. A Template can
 * have any.
 */
export function isTakenDay(
  db: Reader,
  row: Pick<Page, "id" | "parentId" | "template">,
  property: string,
  value: StoredValue | null,
): boolean {
  if (value === null || isTemplate(row)) return false;
  const kept = markedDatabase(db);
  if (kept?.databaseId !== row.parentId || kept?.dayProperty !== property) return false;
  return noteOf(db, value, row.id) !== undefined;
}

/** Throws when a row would get the day of another note. */
export function refuseTakenDay(...row: Parameters<typeof isTakenDay>): void {
  if (!isTakenDay(...row)) return;
  const day = dayInWords(String(row[3]));
  throw new PageError("conflict", `${day} has a note already, and a day has only one.`);
}

/** Throws for the Property that says which day a note is for: it can't go or become another type. */
export function refuseNotesDay(db: Reader, propertyId: string): void {
  if (markedDatabase(db)?.dayProperty !== propertyId) return;
  throw new PageError(
    "conflict",
    "This Date says which day each daily note is for, so it stays as it is.",
  );
}
