// Search's index of texts, in loom.db (migration 0023): what each Page says and
// holds, in the transaction that saves it, and what the person and Claude say in a chat, as the
// Transcript is written. What neither saw, such as everything from before Loom had
// an index, is found by how far each source got, and indexed as the server starts.

import { setImmediate } from "node:timers/promises";
import type { Node } from "@tiptap/pm/model";
import {
  fold,
  linkedFileName,
  pageTitle,
  plainText,
  textKeys,
  type FindableTexts,
  type LinkTarget,
} from "@loom/contract";
import { pageText, readPage } from "@loom/pages";
import { valuesToFind } from "../databases/database-table.ts";
import type { Database, WriteTransaction } from "../db/database.ts";

/** A source has this many rows at most: they are its number times this, and up. */
const rowsEach = 2 ** 20;

/**
 * Puts what a Page holds as a row into the index, in a row of its own there, so
 * that its text needn't be read for it. A Page that isn't indexed yet will be with it.
 */
export function indexValues(tx: WriteTransaction, pageId: string): void {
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
  const { version } = tx.get<{ version: number }>(
    "SELECT version FROM pages WHERE id = ?",
    pageId,
  )!;
  const { number } = reached(tx, textKeys.page(pageId), version);
  tx.run(
    "INSERT OR REPLACE INTO search_index (rowid, text) VALUES (?, ?)",
    number * rowsEach,
    doc ? fold(pageText(doc, nameInText)) : "",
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
      `SELECT key FROM search_sources WHERE number IN
         (SELECT rowid / ${rowsEach} FROM search_index WHERE search_index MATCH ?)`,
      `"${word.replaceAll('"', '""')}"`,
    );
    return new Set([...inText, ...this.#linkingBy(word, isNamed)]);
  }

  havingAmong(keys: readonly string[], word: string, isNamed?: IsNamed): ReadonlySet<string> {
    if (keys.length === 0) return new Set();
    const inText = this.#keys(
      `SELECT key FROM search_sources WHERE key IN (SELECT value FROM json_each(?)) AND EXISTS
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
      this.#db.write((tx) => {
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
