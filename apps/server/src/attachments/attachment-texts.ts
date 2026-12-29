// What the PDFs among the Attachments say, taken out once, for Claude's Read and
// for Search. Each new Attachment is looked at as it comes in, one at a time, and
// what was here before as the server starts. What came of it is noted, a failure
// too, so none is tried twice; all of it goes with the Attachment. That a PDF is
// being read is noted before it begins: one over which Loom ended twice, whatever
// ended it, counts as too much, or each start would try it again.

import { open } from "node:fs/promises";
import { setImmediate } from "node:timers/promises";
import type { Database, WriteTransaction } from "../db/database.ts";
import { indexAttachment } from "../search/search-index.ts";
import { inParts } from "../text-parts.ts";
import type { Attachments } from "./attachments.ts";
import { readPdf, type PdfText } from "./pdf-text.ts";

/** What is known of an Attachment's text; `other` when it is no PDF. */
export interface AttachmentText {
  outcome: PdfText["outcome"] | "other";
  cut: boolean;
  /** How many parts the text has; `part` gives one. */
  parts: number;
}

/** What is noted of one that is being read, for the first time and once more after Loom ended over it. */
const begun = "begun";
const begunAgain = "begun-again";
const isBegun = `outcome IN ('${begun}', '${begunAgain}')`;

export class AttachmentTexts {
  readonly #db: Database;
  readonly #attachments: Pick<Attachments, "open">;
  /** Those still to look at, the next one first. */
  #waiting: string[] = [];
  /** Settle once one was looked at, whatever came of it. */
  readonly #asked = new Map<string, PromiseWithResolvers<void>>();
  #isBusy = false;
  /** The one being read, and what was noted of it before. */
  #reading: { id: string; before: string | null } | null = null;
  readonly #stop = new AbortController();

  constructor({ db, attachments }: { db: Database; attachments: Pick<Attachments, "open"> }) {
    this.#db = db;
    this.#attachments = attachments;
  }

  /** One came in. */
  added(id: string): void {
    if (this.#noted(id) || this.#waiting.includes(id)) return;
    this.#waiting.push(id);
    void this.#goOn();
  }

  /** Looks at those nobody has looked at yet. */
  catchUp(): void {
    const left = this.#db.all<{ id: string }>(
      `SELECT id FROM attachments WHERE id NOT IN
         (SELECT attachment_id FROM attachment_texts WHERE NOT ${isBegun})`,
    );
    for (const { id } of left) this.added(id);
  }

  /**
   * What is known of one's text. One that wasn't looked at yet comes next, and is
   * waited for; null when that takes longer than `ms`, or it can't be looked at now.
   */
  async of(id: string, ms: number): Promise<AttachmentText | null> {
    const noted = this.#noted(id);
    if (noted) return noted;
    if (this.#stop.signal.aborted || this.#db.readOnly) return null;
    const asked = this.#asked.get(id) ?? Promise.withResolvers<void>();
    this.#asked.set(id, asked);
    this.#waiting = [id, ...this.#waiting.filter((each) => each !== id)];
    void this.#goOn();
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<void>((resolve) => (timer = setTimeout(resolve, ms)));
    await Promise.race([asked.promise, late]);
    clearTimeout(timer);
    return this.#noted(id);
  }

  /** One part of a text, from 1 on. */
  part(id: string, part: number): string | undefined {
    return this.#db.get<{ text: string }>(
      "SELECT text FROM attachment_text_parts WHERE attachment_id = ? AND part = ?",
      id,
      part - 1,
    )?.text;
  }

  stop(): void {
    this.#leave();
    this.#stop.abort();
    for (const { resolve } of this.#asked.values()) resolve();
  }

  #noted(id: string): AttachmentText | null {
    const row = this.#db.get<{ outcome: AttachmentText["outcome"]; cut: number; parts: number }>(
      `SELECT outcome, cut,
         (SELECT count(*) FROM attachment_text_parts AS part WHERE part.attachment_id = ?1) AS parts
       FROM attachment_texts WHERE attachment_id = ?1 AND NOT ${isBegun}`,
      id,
    );
    return row ? { ...row, cut: row.cut === 1 } : null;
  }

  async #goOn(): Promise<void> {
    if (this.#isBusy || this.#db.readOnly) return;
    this.#isBusy = true;
    for (
      let id = this.#waiting.shift();
      id !== undefined && !this.#stop.signal.aborted;
      id = this.#waiting.shift()
    ) {
      try {
        if (!this.#noted(id)) await this.#lookAt(id);
      } catch (error) {
        // It says nothing about the PDF, so the next start tries again.
        this.#leave();
        if (!this.#stop.signal.aborted) {
          console.error(`[attachments] ${id} couldn't be looked at for its text:`, error);
        }
      }
      this.#asked.get(id)?.resolve();
      this.#asked.delete(id);
    }
    this.#isBusy = false;
  }

  async #lookAt(id: string): Promise<void> {
    const found = await this.#attachments.open(id);
    // Missing: once it is back it is looked at.
    if (!found) return;
    const read = (await isPdfInside(found.path))
      ? await this.#read(id, found.path)
      : ({ outcome: "other" } as const);
    const parts = read.outcome === "text" ? inParts(read.text) : [];
    // From a time that was cut off.
    this.#write(id, (tx) => {
      tx.run("DELETE FROM attachment_text_parts WHERE attachment_id = ?", id);
    });
    for (const [part, text] of parts.entries()) {
      // A long text would hold up everything else.
      await setImmediate();
      if (this.#stop.signal.aborted) return;
      this.#write(id, (tx) => {
        tx.run(
          "INSERT INTO attachment_text_parts (attachment_id, part, text) VALUES (?, ?, ?)",
          id,
          part,
          text,
        );
        indexAttachment(tx, id, part, text);
      });
    }
    this.#write(id, (tx) => {
      tx.run(
        "INSERT OR REPLACE INTO attachment_texts (attachment_id, outcome, cut) VALUES (?, ?, ?)",
        id,
        read.outcome,
        read.outcome === "text" && read.cut ? 1 : 0,
      );
    });
    this.#reading = null;
  }

  /** Reads a PDF, and notes before it that it does. */
  async #read(id: string, path: string): Promise<PdfText> {
    const { outcome: before = null } =
      this.#db.get<{ outcome: string }>(
        "SELECT outcome FROM attachment_texts WHERE attachment_id = ?",
        id,
      ) ?? {};
    if (before === begunAgain) return { outcome: "too-much" };
    this.#note(id, before === null ? begun : begunAgain);
    this.#reading = { id, before };
    return readPdf(path, this.#stop.signal);
  }

  /** Leaves the one being read as if this time had never been. */
  #leave(): void {
    if (this.#reading) this.#note(this.#reading.id, this.#reading.before);
    this.#reading = null;
  }

  #note(id: string, outcome: string | null): void {
    this.#write(id, (tx) => {
      if (outcome === null) tx.run("DELETE FROM attachment_texts WHERE attachment_id = ?", id);
      else {
        tx.run(
          "INSERT OR REPLACE INTO attachment_texts (attachment_id, outcome) VALUES (?, ?)",
          id,
          outcome,
        );
      }
    });
  }

  /** Writes of one only while Loom has it: it may have been removed meanwhile. */
  #write(id: string, change: (tx: WriteTransaction) => void): void {
    if (this.#stop.signal.aborted) return;
    this.#db.write((tx) => {
      if (tx.get("SELECT 1 FROM attachments WHERE id = ?", id)) change(tx);
    });
  }
}

/** By how it begins, whatever it is called. Some have a few bytes of something else before that. */
async function isPdfInside(path: string): Promise<boolean> {
  const file = await open(path, "r");
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(1024), 0, 1024, 0);
    return buffer.subarray(0, bytesRead).includes("%PDF-");
  } finally {
    await file.close();
  }
}
