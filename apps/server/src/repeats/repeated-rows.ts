// Which rows a Template made by itself, for which day and with what
// (docs/adr/0011). What follows from that is for `Repeats` to do.

import type { Day, StoredValue } from "@loom/contract";
import type { RepeatedRow } from "@loom/databases";
import type { Reader } from "../databases/database-table.ts";
import type { WriteTransaction } from "../db/database.ts";

/**
 * What of a row follows its Template: its "title", its "icon", and its values by the ids of
 * their Properties. What it has none of isn't there.
 */
export type Given = Record<string, StoredValue | null>;

/** What a row was made with. */
export interface MadeWith {
  /** What it held then, or was given since because its Template changed. */
  held: Given;
  /** What its Template gave: the same, but for a link to a Page that is inside of both. */
  given: Given;
  /** How many Pages came inside it. */
  inside: number;
}

export interface KeptRow {
  day: Day;
  pageId: string;
  state: RepeatedRow["state"];
  madeWith: MadeWith | null;
}

export const rowsOf = (db: Reader, templateId: string): KeptRow[] =>
  db
    .all<{ day: Day; page_id: string; state: KeptRow["state"]; made_with: string | null }>(
      "SELECT day, page_id, state, made_with FROM repeated_rows WHERE template_id = ? ORDER BY day",
      templateId,
    )
    .map(({ day, page_id: pageId, state, made_with: made }) => ({
      day,
      pageId,
      state,
      madeWith: made === null ? null : (JSON.parse(made) as MadeWith),
    }));

export function keepRow(
  tx: WriteTransaction,
  templateId: string,
  { day, pageId, state, madeWith }: KeptRow,
): void {
  tx.run(
    `INSERT INTO repeated_rows (template_id, day, page_id, state, made_with) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT DO UPDATE
     SET page_id = excluded.page_id, state = excluded.state, made_with = excluded.made_with`,
    templateId,
    day,
    pageId,
    state,
    madeWith && JSON.stringify(madeWith),
  );
}

/** The Template that made a row by itself, and for which day; undefined for any other Page. */
export const madeBy = (db: Reader, pageId: string): { template: string; day: Day } | undefined =>
  db.get(
    `SELECT template_id AS template, day FROM repeated_rows
     WHERE page_id = ? AND made_with IS NOT NULL`,
    pageId,
  );

/** The day a Template was looked at last; null for one that didn't repeat then. */
export const lookedOn = (db: Reader, templateId: string): Day | null =>
  db.get<{ day: Day }>("SELECT looked_on AS day FROM repeats WHERE template_id = ?", templateId)
    ?.day ?? null;

export function lookedAt(tx: WriteTransaction, templateId: string, day: Day): void {
  tx.run(
    `INSERT INTO repeats (template_id, looked_on) VALUES (?, ?)
     ON CONFLICT DO UPDATE SET looked_on = excluded.looked_on`,
    templateId,
    day,
  );
}

/** It doesn't repeat any more. */
export const lookNoMore = (tx: WriteTransaction, templateId: string): void =>
  tx.run("DELETE FROM repeats WHERE template_id = ?", templateId);

/** The Templates that repeat by their Database's setup, or did as they were looked at last. */
export const repeating = (db: Reader): string[] =>
  db
    .all<{ id: string }>(
      `SELECT each.value ->> 'template' AS id
       FROM databases, json_each(databases.setup, '$.repeats') AS each
       UNION SELECT template_id FROM repeats`,
    )
    .map(({ id }) => id);

/** Lets go of what is kept for a Template that is gone for good. */
export function forgetTemplate(tx: WriteTransaction, templateId: string): void {
  lookNoMore(tx, templateId);
  tx.run("DELETE FROM repeated_rows WHERE template_id = ?", templateId);
}
