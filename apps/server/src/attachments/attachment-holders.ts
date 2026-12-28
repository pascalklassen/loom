// What can hold an Attachment: everything in whose texts one can be named. The
// folder is only cleared of what none of these names (attachments.ts), so whatever
// else comes to hold one, such as a chat, has to be a holder too, before the first
// Attachment gets into it.

import { inflateRawSync } from "node:zlib";
import type { Database } from "../db/database.ts";

export interface HeldText {
  text: string;
  /** Given for one that never changes: it is read once, and then in `seen`. */
  key?: string;
}

export interface AttachmentHolder {
  /**
   * Every text it keeps that may name an Attachment by its id, but for those in
   * `seen`. It is read a little at a time, with changes to the database in between,
   * so it keeps no query open over a `yield`. Throws when one can't be read: then
   * nothing is removed.
   */
  texts(seen: ReadonlySet<string>): Iterable<HeldText>;
}

/** The ids a text names, wherever they stand in it: no format has to be understood for that. */
export const idsIn = (text: string): string[] =>
  text.match(/(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])/g) ?? [];

/** So many rows at once. */
const atOnce = 200;

/**
 * Pages: what each says now, those in the Trash and the newest Version among them;
 * its older Versions; and the single changes of the last 30 days, from which Undo
 * can bring back what no Version shows.
 */
export function pageHolder(db: Database): AttachmentHolder {
  return {
    *texts(seen) {
      for (const { id } of db.all<{ id: string }>("SELECT id FROM pages")) {
        const page = db.get<{ doc: string }>("SELECT doc FROM pages WHERE id = ?", id);
        if (page) yield { text: page.doc };
      }
      yield* rows<{ edit: string }>(db, "page_changes", "edit", seen, ({ edit }) => edit);
      yield* rows<{ content: Uint8Array | null }>(
        db,
        "page_versions",
        "content",
        seen,
        // Without one it is the Page as it is now.
        ({ content }) => content && inflateRawSync(content).toString(),
      );
    },
  };
}

/** The rows of a table whose content never changes once it is there. */
function* rows<Row>(
  db: Database,
  table: string,
  column: string,
  seen: ReadonlySet<string>,
  read: (row: Row) => string | null,
): Iterable<HeldText> {
  const ids = db.all<{ id: number }>(`SELECT id FROM ${table} ORDER BY id`).map(({ id }) => id);
  const left = ids.filter((id) => !seen.has(`${table}:${id}`));
  for (let at = 0; at < left.length; at += atOnce) {
    const some = db.all<Row & { id: number }>(
      `SELECT id, ${column} FROM ${table} WHERE id IN (SELECT value FROM json_each(?))`,
      JSON.stringify(left.slice(at, at + atOnce)),
    );
    for (const row of some) {
      const text = read(row);
      if (text !== null) yield { key: `${table}:${row.id}`, text };
    }
  }
}
