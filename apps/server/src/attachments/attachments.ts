// Attachments: Loom keeps each one once, in a folder beside its database, for as
// long as anything holds it (docs/adr/0008-pages-live-in-looms-database.md). This
// takes them in, hands them out only when they are what their name says, puts a
// damaged or missing one back from a backup, and removes what nothing holds.
//
// Removing is the one thing here that can lose what the person wrote. So whatever
// is in doubt stays: one that is new and in no Page yet, all of them while
// something that may hold one can't be read, and all of them while a newer Loom's
// tables, or a damaged database that was kept, may name some this one doesn't see.

import { createHash, randomBytes } from "node:crypto";
import { existsSync, readdirSync, rmSync } from "node:fs";
import { mkdir, rm, stat } from "node:fs/promises";
import { basename, dirname } from "node:path";
import { setImmediate } from "node:timers/promises";
import {
  keptWholeSince,
  maxAttachmentBytes,
  type AttachmentArrival,
  type AttachmentState,
} from "@loom/contract";
import { t } from "@loom/language";
import { moveFile, syncFile, writeUnfinished } from "../atomic-file.ts";
import { ReadOnlyDatabaseError, type Database } from "../db/database.ts";
import {
  arrivingPath,
  attachmentPath,
  attachmentsIn,
  copyAttachment,
  isWhole,
  removeUnfinished,
  sizeOf,
} from "./attachment-files.ts";
import { idsIn, type AttachmentHolder } from "./attachment-holders.ts";
import { SpokenError } from "../settings/spoken-error.ts";

/** A request about an Attachment the server refuses, with a message fit to show the person. */
export class AttachmentError extends SpokenError {
  readonly reason = "invalid";

  constructor(say: () => string) {
    super(say);
    this.name = "AttachmentError";
  }
}

/** The connection was lost in the middle of a part. What came of it stays, and it goes on from there. */
export class CutOffError extends Error {}

export interface AttachmentsOptions {
  db: Database;
  /** The folder they lie in. */
  dir: string;
  now: () => number;
  holders: readonly AttachmentHolder[];
  /** The folders with the backups' copies, the nearest first. */
  backups: () => readonly string[];
  /** Its folder has none yet that it knows: each comes from `backups` once it is asked for. */
  startsEmpty?: true;
  /** One is here, whole and noted. */
  onAdded?: (id: string) => void;
}

/** One that is on its way in and hasn't gone on for this long starts anew. */
const arrivingMs = 2 * 24 * 60 * 60_000;
/** A connection that was lost sends nothing, and doesn't say so: the next try waits for it this long. */
const stalledMs = 10_000;
/** So long at a time are the texts read that may hold one. */
const sliceMs = 20;

export class Attachments {
  readonly #options: AttachmentsOptions;
  readonly #db: Database;
  readonly #dir: string;
  /** Files found whole, by their size and time then: they are hashed once, and again each day. */
  readonly #whole = new Map<string, string>();
  /** What is being done to one: a second request for the same waits. */
  readonly #turns = new Map<string, Promise<unknown>>();
  #stopped = false;

  constructor(options: AttachmentsOptions) {
    this.#options = options;
    this.#db = options.db;
    this.#dir = options.dir;
  }

  // -- coming in

  /** Says how much of one is here, before it is sent. */
  begin(id: string, size: number): Promise<AttachmentArrival> {
    this.#refuse(size);
    return this.#inTurn(id, async () => {
      if (await this.#good(id)) {
        // Added once more, it is new again, so that it stays until its Page is saved.
        this.#note(id, size);
        // It may just have been removed, for the last time now.
        if (existsSync(attachmentPath(this.#dir, id))) return { have: size, here: true };
      }
      return { have: await this.#arrived(id, size), here: false };
    });
  }

  /** Takes the bytes from `at` on, straight to disk. With the last of them it is checked and here. */
  take(
    id: string,
    { size, at, bytes }: { size: number; at: number; bytes: AsyncIterable<Uint8Array> },
  ): Promise<{ took: boolean; arrival: AttachmentArrival }> {
    this.#refuse(size);
    return this.#inTurn(id, async () => {
      const have = await this.#arrived(id, size);
      if (at !== have) {
        const here = await this.#good(id);
        return { took: false, arrival: { have: here ? size : have, here } };
      }
      await mkdir(this.#dir, { recursive: true });
      const path = arrivingPath(this.#dir, id);
      let end: number;
      try {
        end = await writeUnfinished(path, at, flowing(bytes), size);
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        await rm(path, { force: true });
        throw new AttachmentError(() => t("refused.files.tooMuch"));
      }
      if (end < size) return { took: true, arrival: { have: end, here: false } };
      if (!(await this.#finish(path, id, size))) {
        // It was all here before, from a crash say: then it starts anew.
        if (at === size && size > 0) return { took: true, arrival: { have: 0, here: false } };
        throw new AttachmentError(() => t("refused.files.damaged"));
      }
      return { took: true, arrival: { have: size, here: true } };
    });
  }

  /**
   * Keeps one the server has itself: read from a Worktree, or fetched for the
   * person. Refuses one over the limit, and keeps nothing then.
   */
  async add(name: string, bytes: AsyncIterable<Uint8Array>): Promise<{ id: string; size: number }> {
    this.#refuse(0);
    await mkdir(this.#dir, { recursive: true });
    const hash = createHash("sha256");
    async function* hashed() {
      for await (const chunk of bytes) {
        hash.update(chunk);
        yield chunk;
      }
    }
    // Which it is shows only at its end, so until then it goes by a name of its own.
    const own = randomBytes(32).toString("hex");
    const path = arrivingPath(this.#dir, own);
    try {
      const size = await writeUnfinished(path, 0, hashed(), maxAttachmentBytes);
      const id = hash.digest("hex");
      await this.#inTurn(id, () => this.#finish(path, id, size));
      return { id, size };
    } catch (error) {
      await rm(path, { force: true });
      if (error instanceof RangeError)
        throw new AttachmentError(() => t("refused.files.tooLarge", { name }));
      throw error;
    }
  }

  #refuse(size: number): void {
    if (this.#db.readOnly) throw new ReadOnlyDatabaseError(this.#db.path);
    if (size > maxAttachmentBytes) throw new AttachmentError(() => t("refused.files.thisTooLarge"));
  }

  /**
   * How much of one is here, unfinished: all of it when only the last step failed, which a
   * part without a byte then tries again. More than it has in all is of no use.
   */
  async #arrived(id: string, size: number): Promise<number> {
    const have = (await stat(arrivingPath(this.#dir, id)).catch(() => null))?.size ?? 0;
    return have <= size ? have : 0;
  }

  /** Gives a whole file its name, once it is sure that it is what the name says. */
  async #finish(path: string, id: string, size: number): Promise<boolean> {
    await syncFile(path);
    if (!(await isWhole(path, id))) {
      await rm(path, { force: true });
      return false;
    }
    // First, so that it is new from the moment it lies there.
    this.#note(id, size);
    await moveFile(path, attachmentPath(this.#dir, id));
    this.#whole.delete(id);
    this.#options.onAdded?.(id);
    return true;
  }

  /** Notes that one came in now. */
  #note(id: string, size: number): void {
    this.#db.write((tx) =>
      tx.run(
        `INSERT INTO attachments (id, size, added_at) VALUES (?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET added_at = excluded.added_at`,
        id,
        size,
        this.#options.now(),
      ),
    );
  }

  // -- handing out

  /** Where one lies, and its size; null when Loom doesn't have it, damaged ones included. */
  async open(id: string): Promise<{ path: string; size: number } | null> {
    if (!(await this.#inTurn(id, () => this.#goodOrPutBack(id)))) return null;
    const size = await sizeOf(this.#dir, id);
    return size === null ? null : { path: attachmentPath(this.#dir, id), size };
  }

  async states(ids: readonly string[]): Promise<{ id: string; state: AttachmentState }[]> {
    const states: { id: string; state: AttachmentState }[] = [];
    for (const id of ids) {
      const state = (await this.open(id)) ? "here" : this.#isKnown(id) ? "missing" : "unsent";
      states.push({ id, state });
    }
    return states;
  }

  #isKnown(id: string): boolean {
    return !!this.#db.get("SELECT 1 FROM attachments WHERE id = ?", id);
  }

  /** Whether the file is there and is what its name says. It is read again only when it changed, or `anew`. */
  async #good(id: string, anew = false): Promise<boolean> {
    const info = await stat(attachmentPath(this.#dir, id)).catch(() => null);
    const now = info && `${info.size}:${info.mtimeMs}`;
    if (!anew && now && this.#whole.get(id) === now) return true;
    this.#whole.delete(id);
    if (!now || !(await isWhole(attachmentPath(this.#dir, id), id))) return false;
    this.#whole.set(id, now);
    return true;
  }

  async #goodOrPutBack(id: string, anew = false): Promise<boolean> {
    if (await this.#good(id, anew)) return true;
    for (const folder of this.#options.backups()) {
      try {
        if (!(await copyAttachment(id, [folder], this.#dir))) continue;
      } catch (error) {
        console.error(`[attachments] ${id} can't be put back from ${folder}:`, error);
        continue;
      }
      if (!this.#options.startsEmpty) {
        console.error(`[attachments] ${id} was damaged or missing, and is back from ${folder}.`);
      }
      return this.#good(id);
    }
    return false;
  }

  // -- looking after them

  /** Takes in what lies in the folder and isn't noted: from before a restored backup, or a crash. */
  async adopt(): Promise<void> {
    if (this.#db.readOnly) return;
    for (const id of await attachmentsIn(this.#dir)) {
      if (this.#stopped) return;
      const size = this.#isKnown(id) ? null : await sizeOf(this.#dir, id);
      if (size !== null && !this.#stopped) this.#note(id, size);
    }
  }

  /**
   * Reads every one again, and puts back from a backup what is damaged or missing.
   * Answers whether it got through all of them.
   */
  async check(): Promise<boolean> {
    for (const { id } of this.#db.all<{ id: string }>("SELECT id FROM attachments")) {
      if (this.#stopped) return false;
      if (await this.#inTurn(id, () => this.#goodOrPutBack(id, true))) continue;
      console.error(`[attachments] ${id} is damaged or missing, and no backup has it.`);
    }
    return true;
  }

  /**
   * Removes what nothing holds any more. One that came in within the last 30 days
   * stays in any case: it may be in what a device hasn't sent yet.
   */
  async tidy(): Promise<void> {
    if (this.#db.mode !== "current") return;
    const now = this.#options.now();
    await removeUnfinished(this.#dir, now - arrivingMs);
    const isOld = "SELECT id FROM attachments WHERE added_at < ?";
    const since = keptWholeSince(now);
    const old = () => this.#db.all<{ id: string }>(isOld, since).map(({ id }) => id);
    if (this.#stopped || old().length === 0 || this.#hasDamagedDatabase()) return;
    const held = new Set<string>();
    const seen = new Set<string>();
    const look = function* (holders: readonly AttachmentHolder[]) {
      for (const holder of holders) {
        for (const { text, key } of holder.texts(seen)) {
          for (const id of idsIn(text)) held.add(id);
          yield;
          // Only once it is read whole.
          if (key !== undefined) seen.add(key);
        }
      }
    };
    const { holders } = this.#options;
    try {
      let until = performance.now() + sliceMs;
      for (const _ of look(holders)) {
        if (performance.now() < until) continue;
        await setImmediate();
        if (this.#stopped) return;
        until = performance.now() + sliceMs;
      }
      if (old().every((id) => held.has(id))) return;
      // What was read may have changed since, and one may have moved from a text that
      // wasn't read yet into one that was. So once more, now without a pause: all that
      // can change, and what is new. From here on nothing else runs until they are gone.
      for (const _ of look(holders)) continue;
    } catch (error) {
      console.error("[attachments] Nothing is removed, as not all could be read:", error);
      return;
    }
    const left = old().filter((id) => !held.has(id));
    for (const id of left) {
      try {
        rmSync(attachmentPath(this.#dir, id), { force: true });
      } catch (error) {
        // In use, say. It is tried again the next day.
        console.error(`[attachments] ${id} can't be removed:`, error);
        continue;
      }
      this.#whole.delete(id);
      this.#db.write((tx) => tx.run("DELETE FROM attachments WHERE id = ?", id));
    }
  }

  /** One that a restore, or a start without a backup, set aside: it may yet be read, and name some. */
  #hasDamagedDatabase(): boolean {
    const { path } = this.#db;
    return readdirSync(dirname(path)).some((name) => name.startsWith(`${basename(path)}.damaged-`));
  }

  stop(): void {
    this.#stopped = true;
  }

  #inTurn<T>(id: string, task: () => Promise<T>): Promise<T> {
    const before = this.#turns.get(id) ?? Promise.resolve();
    const run = before.then(task, task);
    const settled = run.catch(() => {});
    this.#turns.set(id, settled);
    void settled.then(() => {
      if (this.#turns.get(id) === settled) this.#turns.delete(id);
    });
    return run;
  }
}

/** The same bytes, as long as they keep coming. */
async function* flowing(bytes: AsyncIterable<Uint8Array>): AsyncIterable<Uint8Array> {
  const each = bytes[Symbol.asyncIterator]();
  for (;;) {
    let timer: NodeJS.Timeout | undefined;
    const stalled = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new CutOffError("The rest never came")), stalledMs);
    });
    let next: IteratorResult<Uint8Array>;
    try {
      next = await Promise.race([each.next(), stalled]);
    } finally {
      clearTimeout(timer);
    }
    if (next.done) return;
    yield next.value;
  }
}
