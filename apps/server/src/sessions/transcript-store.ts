// Transcripts in loom.db. Each event is numbered and buffered at once, and the
// buffer is written within `flushMs`: every commit fsyncs, so writing each
// streamed delta on its own would be slow. A block's deltas are deleted when
// its final text is written. What was said goes into Search's index with it.

import { transcriptEvent, type TranscriptEntry, type TranscriptEvent } from "@loom/contract";
import type { Database } from "../db/database.ts";
import { indexChat } from "../search/search-index.ts";

interface EntryRow {
  seq: number;
  at: number;
  event: string;
}

interface Buffered extends TranscriptEntry {
  sessionId: string;
}

const blockOf = (event: TranscriptEvent): string | null =>
  event.type === "text" || event.type === "text-delta" ? event.blockId : null;

export class TranscriptStore {
  readonly #db: Database;
  readonly #flushMs: number;
  readonly #nextSeq = new Map<string, number>();
  #buffer: Buffered[] = [];
  #timer: NodeJS.Timeout | null = null;
  #closed = false;

  constructor(db: Database, { flushMs = 100 }: { flushMs?: number } = {}) {
    this.#db = db;
    this.#flushMs = flushMs;
  }

  /** Numbers `event` as the Session's next entry and buffers it for writing. */
  append(sessionId: string, event: TranscriptEvent, at: number): TranscriptEntry {
    const seq = this.#takeSeq(sessionId);
    const entry: TranscriptEntry = { seq, at, event };
    // After close the database may be gone; a late event is only published.
    if (this.#closed) return entry;
    this.#buffer.push({ ...entry, sessionId });
    this.#timer ??= setTimeout(() => this.flush(), this.#flushMs);
    return entry;
  }

  /** Writes everything buffered, in one transaction. */
  flush(): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    if (this.#buffer.length === 0) return;
    const pending = this.#buffer;
    this.#buffer = [];
    this.#db.write((tx) => {
      for (const { sessionId, seq, at, event } of pending) {
        const block = blockOf(event);
        if (event.type === "text") {
          tx.run(
            "DELETE FROM transcript_entries WHERE session_id = ? AND block_id = ? AND type = 'text-delta'",
            sessionId,
            event.blockId,
          );
        }
        tx.run(
          "INSERT INTO transcript_entries (session_id, seq, at, type, block_id, event) VALUES (?, ?, ?, ?, ?, ?)",
          sessionId,
          seq,
          at,
          event.type,
          block,
          JSON.stringify(event),
        );
      }
      const heard = pending.filter(({ event }) => event.type !== "text-delta");
      for (const id of new Set(heard.map(({ sessionId }) => sessionId))) indexChat(tx, id);
    });
  }

  /**
   * The Session's Transcript in order. Each block still streaming is one
   * `text-delta` entry holding all its text so far, at its first delta's place.
   * Entries this build can't read are left out.
   */
  read(sessionId: string): TranscriptEntry[] {
    this.flush();
    const rows = this.#db.all<EntryRow>(
      "SELECT seq, at, event FROM transcript_entries WHERE session_id = ? ORDER BY seq",
      sessionId,
    );
    const entries: TranscriptEntry[] = [];
    const streaming = new Map<string, number>();
    for (const row of rows) {
      const parsed = transcriptEvent.safeParse(JSON.parse(row.event));
      if (!parsed.success) continue;
      const event = parsed.data;
      if (event.type === "text-delta") {
        const at = streaming.get(event.blockId);
        const folded = at === undefined ? undefined : entries[at];
        if (folded?.event.type === "text-delta") {
          entries[at!] = {
            ...folded,
            event: { ...folded.event, text: folded.event.text + event.text },
          };
          continue;
        }
        streaming.set(event.blockId, entries.length);
      }
      entries.push({ seq: row.seq, at: row.at, event });
    }
    return entries;
  }

  /** Writes what is buffered; later entries are numbered but not written. */
  close(): void {
    this.flush();
    this.#closed = true;
  }

  #takeSeq(sessionId: string): number {
    let next = this.#nextSeq.get(sessionId);
    if (next === undefined) {
      const row = this.#db.get<{ last: number | null }>(
        "SELECT MAX(seq) AS last FROM transcript_entries WHERE session_id = ?",
        sessionId,
      );
      // Every entry since this store opened was numbered here, so the table
      // knows all the others.
      next = (row?.last ?? 0) + 1;
    }
    this.#nextSeq.set(sessionId, next + 1);
    return next;
  }
}
