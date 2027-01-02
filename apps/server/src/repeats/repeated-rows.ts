// Which rows a Template made by itself, for which day and with what
// (docs/adr/0011). What follows from that is for `Repeats` to do.

import { randomUUID } from "node:crypto";
import type { Day, StoredValue } from "@loom/contract";
import type { RepeatedRow } from "@loom/databases";
import type { Reader } from "../databases/database-table.ts";
import type { WriteTransaction } from "../db/database.ts";
import { renamed, type IdsInCopy } from "../pages/copy-page.ts";

/**
 * What of a row follows its Template: its "title", its "icon", each part of its look (`stylePartNames`) as JSON, and its values by the ids of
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

/** What a Template makes rows for: a row of another Database, or itself. */
export interface MadeFor {
  template: string;
  /** The row's Page; "" for itself. */
  page: string;
}
export const itself = "";

export interface KeptRow {
  day: Day;
  pageId: string;
  state: RepeatedRow["state"];
  madeWith: MadeWith | null;
}

export const rowsOf = (db: Reader, { template, page }: MadeFor): KeptRow[] =>
  db
    .all<{ day: Day; page_id: string; state: KeptRow["state"]; made_with: string | null }>(
      `SELECT day, page_id, state, made_with FROM repeated_rows
       WHERE template_id = ? AND for_page = ? ORDER BY day`,
      template,
      page,
    )
    .map(({ day, page_id: pageId, state, made_with: made }) => ({
      day,
      pageId,
      state,
      madeWith: made === null ? null : (JSON.parse(made) as MadeWith),
    }));

export function keepRow(
  tx: WriteTransaction,
  { template, page }: MadeFor,
  { day, pageId, state, madeWith }: KeptRow,
): void {
  tx.run(
    `INSERT INTO repeated_rows (template_id, for_page, day, page_id, state, made_with)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT DO UPDATE
     SET page_id = excluded.page_id, state = excluded.state, made_with = excluded.made_with`,
    template,
    page,
    day,
    pageId,
    state,
    madeWith && JSON.stringify(madeWith),
  );
}

/**
 * Has the Templates of each Database that was copied go on from where they are. A row that
 * wasn't copied, being in the Trash, is gone in the copy.
 */
export function copyRepeats(tx: WriteTransaction, ids: IdsInCopy): void {
  const templates = tx
    .all<{ id: string; home: string }>(
      `SELECT id, parent_id AS home FROM pages
       WHERE id IN (SELECT template_id FROM repeats UNION SELECT template_id FROM repeated_rows)`,
    )
    // One copied by itself doesn't repeat.
    .filter(({ id, home }) => ids.has(id) && ids.has(home));
  for (const { id } of templates) putRepeats(tx, id, repeatsOf(tx, id), ids);
}

/** What is kept of the rows a Template made, for one row of another Database or for itself. */
export interface KeptRepeat {
  /** The row's Page; "" for itself. */
  page: string;
  /** Null for one that didn't repeat as it was looked at last. */
  lookedOn: Day | null;
  rows: KeptRow[];
}

/**
 * All that is kept of a Template's rows, for a copy of it. That the text of one was written
 * in is known by its Page's version, which a copy has none of: so such a row is theirs there.
 */
export const repeatsOf = (db: Reader, template: string): KeptRepeat[] => {
  const written = new Set(
    db
      .all<{ id: string }>(
        `SELECT page_id AS id FROM repeated_rows JOIN pages ON pages.id = page_id
         WHERE template_id = ? AND version > 0`,
        template,
      )
      .map(({ id }) => id),
  );
  return lookedFor(db, template).map((page) => ({
    page,
    lookedOn: lookedOn(db, { template, page }),
    rows: rowsOf(db, { template, page }).map((row) =>
      row.state === "made" && written.has(row.pageId) ? { ...row, state: "theirs" } : row,
    ),
  }));
};

/** Has the copy of a Template go on from there. */
export function putRepeats(
  tx: WriteTransaction,
  template: string,
  repeats: readonly KeptRepeat[],
  ids: IdsInCopy,
): void {
  for (const { page, lookedOn: day, rows } of repeats) {
    const copy = { template: ids.get(template)!, page: ids.get(page) ?? page };
    if (day !== null) lookedAt(tx, copy, day);
    for (const row of rows) {
      keepRow(tx, copy, {
        ...row,
        pageId: ids.get(row.pageId) ?? randomUUID(),
        madeWith: renamed(row.madeWith, ids),
      });
    }
  }
}

/** Every row a Template made by itself. */
export const madeByThemselves = (db: Reader): Set<string> =>
  new Set(
    db
      .all<{ id: string }>("SELECT page_id AS id FROM repeated_rows WHERE made_with IS NOT NULL")
      .map(({ id }) => id),
  );

/** The Template that made a row by itself, and for which day; undefined for any other Page. */
export const madeBy = (db: Reader, pageId: string): { template: string; day: Day } | undefined =>
  db.get(
    `SELECT template_id AS template, day FROM repeated_rows
     WHERE page_id = ? AND made_with IS NOT NULL`,
    pageId,
  );

/** The rows of another Database that this one's rows were made for as it was looked at last, or itself. */
export const lookedFor = (db: Reader, template: string): string[] =>
  db
    .all<{ page: string }>("SELECT for_page AS page FROM repeats WHERE template_id = ?", template)
    .map(({ page }) => page);

/** The day it was looked at last; null for one that didn't repeat then. */
export const lookedOn = (db: Reader, { template, page }: MadeFor): Day | null =>
  db.get<{ day: Day }>(
    "SELECT looked_on AS day FROM repeats WHERE template_id = ? AND for_page = ?",
    template,
    page,
  )?.day ?? null;

export function lookedAt(tx: WriteTransaction, { template, page }: MadeFor, day: Day): void {
  tx.run(
    `INSERT INTO repeats (template_id, for_page, looked_on) VALUES (?, ?, ?)
     ON CONFLICT DO UPDATE SET looked_on = excluded.looked_on`,
    template,
    page,
    day,
  );
}

/** It doesn't repeat any more. */
export const lookNoMore = (tx: WriteTransaction, { template, page }: MadeFor): void =>
  tx.run("DELETE FROM repeats WHERE template_id = ? AND for_page = ?", template, page);

/** Nor does it for any other row. */
export const lookAtNone = (tx: WriteTransaction, template: string): void =>
  tx.run("DELETE FROM repeats WHERE template_id = ?", template);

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
  lookAtNone(tx, templateId);
  tx.run("DELETE FROM repeated_rows WHERE template_id = ?", templateId);
}
