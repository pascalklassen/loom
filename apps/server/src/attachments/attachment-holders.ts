// What can hold an Attachment: everything in whose texts one can be named. The
// folder is only cleared of what none of these names (attachments.ts), so whatever
// else comes to hold one, such as a message of the person's, has to be a holder too,
// before the first Attachment gets into it.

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
        const page = db.get<{ doc: string; style: string | null }>(
          "SELECT doc, style FROM pages WHERE id = ?",
          id,
        );
        if (page) yield { text: `${page.doc}\n${page.style ?? ""}` };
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

/**
 * Databases: the files of their rows, those in the Trash and those a row holds unseen among
 * them, and what a Button or a rule is set up to give a row. Their older ones are in the
 * Versions and changes of `pageHolder`.
 */
export function databaseHolder(db: Database): AttachmentHolder {
  return {
    *texts() {
      yield* db.all<{ text: string }>(
        `SELECT value AS text FROM property_values WHERE value LIKE '["%/%'`,
      );
      yield* db.all<{ text: string }>("SELECT setup AS text FROM properties");
    },
  };
}

/**
 * Chats: what the person sent with their messages, for as long as the chat is there; and
 * what Claude changed in Pages, which its chat goes on showing whatever becomes of
 * them. What it only read isn't shown there, so it holds nothing.
 */
export function chatHolder(db: Database): AttachmentHolder {
  return {
    *texts(seen) {
      for (const { id } of db.all<{ id: string }>("SELECT id FROM sessions")) {
        const { last } = db.get<{ last: number | null }>(
          "SELECT max(seq) AS last FROM transcript_entries WHERE session_id = ?",
          id,
        )!;
        // What is in a chat stays as it is; it only gets longer.
        const key = `transcript_entries:${id}:${last}`;
        if (last === null || seen.has(key)) continue;
        const results = db.all<{ event: string }>(
          `SELECT event FROM transcript_entries
           WHERE session_id = ? AND type = 'tool-result' AND instr(event, '"change":') > 0`,
          id,
        );
        const sent = db.all<{ attachments: string }>(
          `SELECT event -> 'attachments' AS attachments FROM transcript_entries
           WHERE session_id = ? AND type = 'user-message' AND instr(event, '"attachments":') > 0`,
          id,
        );
        const changes = results.map(({ event }) => {
          const { pages = [] } = JSON.parse(event) as { pages?: { change?: unknown }[] };
          return pages.map(({ change }) => change);
        });
        yield { key, text: JSON.stringify([sent, changes]) };
      }
    },
  };
}

/** Workspaces whose first message waits until their Worktree is there. */
export function firstMessageHolder(db: Database): AttachmentHolder {
  return {
    *texts() {
      yield* db.all<{ text: string }>(
        "SELECT prompt_attachments AS text FROM workspaces WHERE prompt_attachments IS NOT NULL",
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
