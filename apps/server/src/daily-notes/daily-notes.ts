// The daily notes: a row for each day in the one Database that keeps them, made when it
// is asked for. Its first Database comes from Loom's own Template, by "Today" or by hand
// or by Claude; that this one then keeps them, and that a day has at most one, is up to
// `Pages` (daily-table.ts). Which day today is, the clock of the computer Loom runs on says.

import { randomUUID } from "node:crypto";
import type { Node } from "@tiptap/pm/model";
import {
  directlyIn,
  insideOf,
  type DailyNotes as Known,
  type Day,
  type Page,
} from "@loom/contract";
import { fromLooms, longDay } from "@loom/databases";
import { stepAtEnd } from "@loom/pages";
import { docOf } from "@loom/pages/markdown";
import type { Database } from "../db/database.ts";
import { LiveStream, tellAfterEach } from "../live-stream.ts";
import type { ChangedBy, Pages } from "../pages/pages.ts";
import type { Today } from "../today.ts";
import type { Trash } from "../trash/trash.ts";
import { dailyDatabase, noteOf } from "./daily-table.ts";

export interface DailyNotesOptions {
  db: Database;
  pages: Pages;
  trash: Trash;
  today: Today;
}

export class DailyNotes {
  readonly stream: LiveStream<Known, Known>;
  readonly #options: DailyNotesOptions;
  readonly #closing = new AbortController();
  /** As it was told last. */
  #told: Known;

  constructor(options: DailyNotesOptions) {
    const { pages, trash, today } = options;
    this.#options = options;
    this.#told = this.known();
    this.stream = new LiveStream({ snapshot: () => this.known() });
    pages.onChanged((changed) => {
      if (changed.some(({ edit }) => edit.type !== "steps")) this.#tell();
    });
    const { signal } = this.#closing;
    void tellAfterEach(trash.live.stream, signal, () => this.#tell());
    void tellAfterEach(today.stream, signal, () => this.#tell());
  }

  close(): void {
    this.#closing.abort();
  }

  /** The Database that keeps them, null before the person picked its Project, and today's note. */
  known(): Known {
    const { db, today } = this.#options;
    return {
      databaseId: dailyDatabase(db)?.databaseId ?? null,
      todaysId: noteOf(db, today.day) ?? null,
    };
  }

  /** Makes the Database for them, unless there is one that isn't in the Trash. */
  keepIn(projectId: string, by: ChangedBy): Page {
    const { db, pages } = this.#options;
    return db.write(() => {
      const made = fromLooms("daily-notes", randomUUID);
      return this.#database() ?? pages.create({ ...directlyIn(projectId), ...made }, by);
    });
  }

  /**
   * The note of a day, made if there is none, with these blocks after what a Template for
   * every new row says; null without a Database for it that is there.
   */
  noteFor(day: Day, by: ChangedBy, startsWith: readonly Node[] = []): Page | null {
    const { db, pages } = this.#options;
    return db.write(() => {
      const database = this.#database();
      if (!database) return null;
      const there = noteOf(db, day);
      if (there !== undefined) return pages.find(there)!;
      const { dayProperty } = dailyDatabase(db)!;
      // What else it says is from the Template for every new row, as in any Database.
      const note = { title: longDay(day), values: { [dayProperty]: day } };
      const says = startsWith.length > 0 && { doc: docOf(startsWith), addsToTemplate: true };
      return pages.create({ ...insideOf(database), ...note, ...says }, by);
    });
  }

  /** Today's note, made if there is none. */
  openToday(by: ChangedBy): Page | null {
    return this.noteFor(this.#options.today.day, by);
  }

  /** Adds blocks at the end of a day's note, which it makes first if there is none. */
  addTo(day: Day, blocks: readonly Node[], by: ChangedBy): Page | null {
    const { db, pages } = this.#options;
    return db.write(() => {
      if (noteOf(db, day) === undefined) return this.noteFor(day, by, blocks);
      const note = this.noteFor(day, by);
      if (!note) return null;
      const step = stepAtEnd(pages.read(note.id), blocks);
      pages.together(by, (together) => together.write(note.id, [step]));
      return pages.find(note.id)!;
    });
  }

  /** The Database that keeps them, unless it is in the Trash. */
  #database(): Page | undefined {
    const kept = dailyDatabase(this.#options.db);
    return kept && this.#options.pages.find(kept.databaseId);
  }

  #tell(): void {
    const now = this.known();
    const { databaseId, todaysId } = this.#told;
    if (now.databaseId === databaseId && now.todaysId === todaysId) return;
    this.#told = now;
    this.stream.publish(now);
  }
}
