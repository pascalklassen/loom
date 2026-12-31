// Search's index of texts, in loom.db (migration 0023): what each Page says and
// holds, in the transaction that saves it, and what the person and Claude say in a
// chat, as the Transcript is written. A PDF is indexed once, by itself
// (attachment-texts.ts), and found through the Pages that hold it: `page_attachments`
// says which do. What neither saw, such as everything from before Loom had an index, is
// found by how far each source got, and indexed as the server starts.

import { setImmediate } from "node:timers/promises";
import type { Node } from "@tiptap/pm/model";
import {
  attachmentsOfStyle,
  fold,
  linkedFileName,
  pageTitle,
  plainText,
  textKeys,
  type FindableTexts,
  type LinkTarget,
  type PageCover,
  type PageStyle,
} from "@loom/contract";
import { attachmentOf, pageText, readPage } from "@loom/pages";
import { filesOfRow, valuesToFind } from "../databases/database-table.ts";
import type { Database, WriteTransaction } from "../db/database.ts";

/** A source has this many rows at most: they are its number times this, and up. */
const rowsEach = 2 ** 20;
/** In so many parts of a PDF is the line looked for that shows in Search. */
const partsLookedAt = 5;

/**
 * Puts what a Page holds as a row into the index, in a row of its own there, so
 * that its text needn't be read for it. A Page that isn't indexed yet will be with it.
 */
export function indexValues(tx: WriteTransaction, pageId: string): void {
  noteFilesOfRow(tx, pageId);
  const source = tx.get<{ number: number }>(
    "SELECT number FROM search_sources WHERE key = ?",
    textKeys.page(pageId),
  );
  if (!source) return;
  const values = valuesToFind(tx, pageId, { typed: true });
  const row = source.number * rowsEach + 1;
  tx.run("DELETE FROM search_index WHERE rowid = ?", row);
  if (values.length === 0) return;
  tx.run("INSERT INTO search_index (rowid, text) VALUES (?, ?)", row, fold(values.join("\n")));
}

/**
 * What the index has of a link's name: a file's, which the link holds itself. Those of
 * Pages, Workspaces and chats change without this Page (`SearchIndex.#linkingBy`).
 */
const nameInText = (to: LinkTarget): string => (to.kind === "file" ? linkedFileName(to) : "");

/** Puts a Page's text into the index, in place of what it said before. */
export function indexPage(tx: WriteTransaction, pageId: string, doc: Node | null): void {
  const { version, style } = tx.get<{ version: number; style: string | null }>(
    "SELECT version, style FROM pages WHERE id = ?",
    pageId,
  )!;
  const { number } = reached(tx, textKeys.page(pageId), version);
  tx.run(
    "INSERT OR REPLACE INTO search_index (rowid, text) VALUES (?, ?)",
    number * rowsEach,
    doc ? fold(pageText(doc, nameInText)) : "",
  );
  if (!doc) return;
  const looks = style === null ? undefined : (JSON.parse(style) as PageStyle);
  const besides = filesOfRow(tx, pageId).map(({ id }) => id);
  noteAttachments(tx, pageId, doc, [...attachmentsOfStyle(looks), ...besides]);
}

/** Notes which Attachments a Page holds. Most changes are to the words between them. */
function noteAttachments(
  tx: WriteTransaction,
  pageId: string,
  doc: Node,
  others: readonly string[],
): void {
  const held = new Set(others);
  doc.descendants((node) => {
    const file = attachmentOf(node);
    if (file) held.add(file.id);
    return !node.isTextblock;
  });
  const noted = tx.all<{ id: string }>(
    "SELECT attachment_id AS id FROM page_attachments WHERE page_id = ?",
    pageId,
  );
  for (const { id } of noted) {
    if (held.delete(id)) continue;
    tx.run("DELETE FROM page_attachments WHERE page_id = ? AND attachment_id = ?", pageId, id);
  }
  for (const id of held) {
    tx.run("INSERT INTO page_attachments (page_id, attachment_id) VALUES (?, ?)", pageId, id);
  }
}

/** The same for what it holds as a row, while its text stays, which needn't be read for that. */
function noteFilesOfRow(tx: WriteTransaction, pageId: string): void {
  const files = JSON.stringify(filesOfRow(tx, pageId).map(({ id }) => id));
  tx.run(
    `DELETE FROM page_attachments WHERE page_id = ?1
     AND attachment_id NOT IN (SELECT value FROM json_each(?2))
     AND NOT EXISTS (SELECT 1 FROM pages WHERE id = ?1
       AND (instr(doc, attachment_id) > 0 OR instr(coalesce(style, ''), attachment_id) > 0))`,
    pageId,
    files,
  );
  tx.run(
    `INSERT INTO page_attachments (page_id, attachment_id) SELECT ?1, value FROM json_each(?2)
     WHERE value NOT IN (SELECT attachment_id FROM page_attachments WHERE page_id = ?1)`,
    pageId,
    files,
  );
}

/** The same for another cover, while the rest stays, which may have the picture of the one before too. */
export function noteCover(
  tx: WriteTransaction,
  pageId: string,
  { to, before }: { to: PageCover | null; before: PageCover | null },
): void {
  const [was] = attachmentsOfStyle(before ? { cover: before } : {});
  const [is] = attachmentsOfStyle(to ? { cover: to } : {});
  if (was === is) return;
  tx.run(
    `DELETE FROM page_attachments WHERE page_id = ?1 AND attachment_id = ?2
     AND (SELECT instr(doc, ?2) FROM pages WHERE id = ?1) = 0
     AND ?2 NOT IN (SELECT value FROM json_each(?3))`,
    pageId,
    was ?? "",
    JSON.stringify(filesOfRow(tx, pageId).map(({ id }) => id)),
  );
  if (is === undefined) return;
  tx.run(
    `INSERT INTO page_attachments (page_id, attachment_id) SELECT ?1, ?2
     WHERE NOT EXISTS (SELECT 1 FROM page_attachments WHERE page_id = ?1 AND attachment_id = ?2)`,
    pageId,
    is,
  );
}

/** The Pages that hold an Attachment now, those in the Trash included. */
export const pagesHolding = (db: Database, attachmentId: string): string[] =>
  db
    .all<{ id: string }>(
      "SELECT page_id AS id FROM page_attachments WHERE attachment_id = ?",
      attachmentId,
    )
    .map(({ id }) => id);

const attachmentKey = (id: string) => `attachment:${id}`;

/** Puts one part of a PDF's text into the index. */
export function indexAttachment(
  tx: WriteTransaction,
  id: string,
  part: number,
  text: string,
): void {
  const { number } = reached(tx, attachmentKey(id), part);
  tx.run(
    "INSERT OR REPLACE INTO search_index (rowid, text) VALUES (?, ?)",
    number * rowsEach + part,
    fold(text),
  );
}

interface TranscriptRow {
  seq: number;
  type: string;
  block_id: string | null;
  event: string;
}

/** The messages, the person's and Claude's, whose thinking is left out below; and what ends a turn. */
const spoken = "'user-message', 'text', 'text-delta', 'turn-ended', 'ended'";

/**
 * Puts what was said in a chat since the last time into the index. A text that
 * still streams waits, and what comes after it with it; one cut off is taken as
 * far as it got.
 */
export function indexChat(tx: WriteTransaction, sessionId: string): void {
  const key = textKeys.chat(sessionId);
  const before = tx.get<{ upto: number }>("SELECT upto FROM search_sources WHERE key = ?", key);
  const rows = tx.all<TranscriptRow>(
    `SELECT seq, type, block_id, event FROM transcript_entries
     WHERE session_id = ? AND seq > ? AND type IN (${spoken}) ORDER BY seq`,
    sessionId,
    before?.upto ?? 0,
  );
  const { last } = tx.get<{ last: number | null }>(
    "SELECT max(seq) AS last FROM transcript_entries WHERE session_id = ?",
    sessionId,
  )!;
  const said: { seq: number; text: string }[] = [];
  const streaming = new Map<string, { seq: number; text: string }>();
  for (const { seq, type, block_id: block, event } of rows) {
    const { text = "", kind } = JSON.parse(event) as { text?: string; kind?: string };
    if (type === "turn-ended" || type === "ended") {
      said.push(...[...streaming.values()].map((so) => ({ ...so, text: plainText(so.text) })));
      streaming.clear();
    } else if (kind === "thinking") continue;
    else if (type === "text-delta") {
      const so = streaming.get(block!) ?? { seq, text: "" };
      streaming.set(block!, { ...so, text: so.text + text });
    } else said.push({ seq, text: type === "text" ? plainText(text) : text });
  }
  const waits = Math.min(...[...streaming.values()].map(({ seq }) => seq));
  const { number } = reached(tx, key, Math.min(waits - 1, last ?? 0));
  for (const { seq, text } of said) {
    if (seq > waits) continue;
    tx.run(
      "INSERT OR REPLACE INTO search_index (rowid, text) VALUES (?, ?)",
      number * rowsEach + seq,
      fold(text),
    );
  }
}

/** Notes how far a source is indexed. */
function reached(tx: WriteTransaction, key: string, upto: number): { number: number } {
  return tx.get<{ number: number }>(
    `INSERT INTO search_sources (key, upto) VALUES (?, ?)
     ON CONFLICT (key) DO UPDATE SET upto = excluded.upto RETURNING number`,
    key,
    upto,
  )!;
}

/** Whether a link shows its name to whoever searches. */
export type IsNamed = (to: LinkTarget) => boolean;

/** The index as Search looks words up in it. */
export class SearchIndex implements FindableTexts {
  readonly #db: Database;
  #stopped = false;

  constructor(db: Database) {
    this.#db = db;
  }

  /** The index for someone who doesn't get every name that links show. */
  naming(isNamed: IsNamed): FindableTexts {
    return {
      having: (word) => this.having(word, isNamed),
      havingAmong: (keys, word) => this.havingAmong(keys, word, isNamed),
    };
  }

  having(word: string, isNamed?: IsNamed): ReadonlySet<string> {
    const inText = this.#keys(
      `WITH found AS (SELECT key FROM search_sources WHERE number IN
         (SELECT rowid / ${rowsEach} FROM search_index WHERE search_index MATCH ?))
       SELECT key FROM found WHERE key NOT LIKE 'attachment:%'
       UNION SELECT 'page:' || page_id FROM found
         JOIN page_attachments ON key = 'attachment:' || attachment_id`,
      `"${word.replaceAll('"', '""')}"`,
    );
    return new Set([...inText, ...this.#linkingBy(word, isNamed)]);
  }

  havingAmong(keys: readonly string[], word: string, isNamed?: IsNamed): ReadonlySet<string> {
    if (keys.length === 0) return new Set();
    const inText = this.#keys(
      `WITH asked AS (SELECT value AS key FROM json_each(?)),
         texts AS (SELECT key, key AS source FROM asked
           UNION ALL SELECT key, 'attachment:' || attachment_id FROM asked
             JOIN page_attachments ON key = 'page:' || page_id)
       SELECT DISTINCT texts.key FROM texts JOIN search_sources ON search_sources.key = source
       WHERE EXISTS
         (SELECT 1 FROM search_index WHERE rowid BETWEEN number * ${rowsEach}
            AND number * ${rowsEach} + ${rowsEach - 1} AND instr(text, ?) > 0)`,
      JSON.stringify(keys),
      word,
    );
    const linking = this.#linkingBy(word, isNamed);
    return new Set([...inText, ...keys.filter((key) => linking.has(key))]);
  }

  /** The Pages with a link that shows a name with this word. */
  #linkingBy(word: string, isNamed: IsNamed = () => true): ReadonlySet<string> {
    const named = this.#db
      .all<{ kind: "page" | "workspace" | "chat"; id: string; title: string }>(
        `SELECT 'page' AS kind, id, title FROM pages WHERE id IN (SELECT to_page FROM page_links)
         UNION ALL SELECT 'workspace', id, title FROM workspaces
           WHERE id IN (SELECT to_id FROM page_work_links)
         UNION ALL SELECT 'chat', id, title FROM sessions
           WHERE id IN (SELECT to_id FROM page_work_links)`,
      )
      .filter(({ kind, id, title }) => {
        return fold(pageTitle({ title })).includes(word) && isNamed({ kind, id });
      });
    return this.#keys(
      `WITH named AS (SELECT value FROM json_each(?))
       SELECT 'page:' || from_page AS key FROM page_links WHERE to_page IN named
       UNION SELECT 'page:' || from_page FROM page_work_links WHERE to_id IN named`,
      JSON.stringify(named.map(({ id }) => id)),
    );
  }

  /** What was said in a chat, in order, as far as it holds any of the words; as it reads. */
  saidIn(sessionId: string, words: readonly string[]): string[] {
    return this.#db
      .all<{ event: string }>(
        `SELECT coalesce(
             -- A text cut off is all that streamed of it.
             (SELECT json_object('type', 'text', 'text', group_concat(event ->> 'text', '' ORDER BY seq))
              FROM transcript_entries AS part
              WHERE part.session_id = said.session_id AND part.block_id = said.block_id
                AND part.type = 'text-delta' HAVING count(*) > 0),
             event) AS event
         FROM search_sources
           JOIN search_index ON search_index.rowid
             BETWEEN number * ${rowsEach} AND number * ${rowsEach} + ${rowsEach - 1}
           JOIN transcript_entries AS said
             ON said.session_id = ? AND said.seq = search_index.rowid - number * ${rowsEach}
         WHERE key = ? AND (${words.map(() => "instr(search_index.text, ?) > 0").join(" OR ")})
         ORDER BY said.seq`,
        sessionId,
        textKeys.chat(sessionId),
        ...words,
      )
      .map(({ event }) => {
        const { type, text } = JSON.parse(event) as { type: string; text: string };
        return type === "text" ? plainText(text) : text;
      });
  }

  /** The parts of a PDF's text that hold the most of the words, in order; as they read. */
  partsOf(attachmentId: string, words: readonly string[]): string[] {
    const has = words.map(() => "(instr(search_index.text, ?) > 0)").join(" + ");
    return this.#db
      .all<{ text: string }>(
        `SELECT part.text, ${has} AS words FROM search_sources
           JOIN search_index ON search_index.rowid
             BETWEEN number * ${rowsEach} AND number * ${rowsEach} + ${rowsEach - 1}
           JOIN attachment_text_parts AS part
             ON part.attachment_id = ? AND part.part = search_index.rowid - number * ${rowsEach}
         WHERE key = ? AND words > 0 ORDER BY words DESC, part LIMIT ${partsLookedAt}`,
        ...words,
        attachmentId,
        attachmentKey(attachmentId),
      )
      .map(({ text }) => text);
  }

  #keys(sql: string, ...params: string[]): ReadonlySet<string> {
    return new Set(this.#db.all<{ key: string }>(sql, ...params).map(({ key }) => key));
  }

  /**
   * Indexes what the index hasn't seen: all there was before it, what an older Loom
   * wrote meanwhile, and Pages brought to a new format. A few at a time, so
   * the server answers meanwhile.
   */
  async catchUp(): Promise<void> {
    if (this.#db.readOnly) return;
    const pages = this.#db.all<{ id: string }>(
      `SELECT id FROM pages LEFT JOIN search_sources ON key = 'page:' || id
       WHERE upto IS NOT version`,
    );
    const chats = this.#db.all<{ id: string }>(
      `SELECT id FROM sessions LEFT JOIN search_sources ON key = 'chat:' || id
       WHERE coalesce(upto, 0) <
         (SELECT max(seq) FROM transcript_entries WHERE session_id = sessions.id)`,
    );
    const work = [
      ...pages.map(
        ({ id }) =>
          (tx: WriteTransaction) =>
            indexKeptPage(tx, id),
      ),
      ...chats.map(
        ({ id }) =>
          (tx: WriteTransaction) =>
            indexChat(tx, id),
      ),
    ].values();
    for (let next = work.next(); !next.done && !this.#stopped; await setImmediate()) {
      this.#db.writeUnhurried((tx) => {
        const until = performance.now() + 20;
        for (; !next.done && performance.now() < until; next = work.next()) next.value(tx);
      });
    }
  }

  stop(): void {
    this.#stopped = true;
  }
}

function indexKeptPage(tx: WriteTransaction, pageId: string): void {
  const kept = tx.get<{ doc: string }>("SELECT doc FROM pages WHERE id = ?", pageId);
  if (!kept) return;
  indexPage(tx, pageId, readable(kept.doc));
  indexValues(tx, pageId);
}

/** A kept Page's document; null for one from a newer Loom, which has blocks this one doesn't know. */
export function readable(doc: string): Node | null {
  try {
    return readPage(JSON.parse(doc));
  } catch {
    return null;
  }
}
