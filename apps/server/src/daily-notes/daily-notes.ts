// The daily notes: a row for each day in the one Database that keeps them, made when it
// is asked for. Which day today is, the clock of the computer Loom runs on says. That a
// day has at most one is kept in `Pages` (daily-table.ts).

import type { Node } from "@tiptap/pm/model";
import {
  directlyIn,
  insideOf,
  type DailyNotes as Known,
  type Day,
  type Page,
} from "@loom/contract";
import { stepAtEnd, stepsBetween } from "@loom/pages";
import { withAtEnd } from "@loom/pages/passages";
import type { Database } from "../db/database.ts";
import { LiveStream } from "../live-stream.ts";
import type { ChangedBy, Pages } from "../pages/pages.ts";
import type { Today } from "../today.ts";
import type { Trash } from "../trash/trash.ts";
import { newDailyNotes, newNote } from "./daily-template.ts";
import { dailyDatabase, keepDailyNotesIn, noteOf } from "./daily-table.ts";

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
    void this.#tellAfterEach((signal) => trash.live.follow(undefined, signal));
    void this.#tellAfterEach((signal) => today.stream.follow(undefined, signal));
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
    return db.write((tx) => {
      const there = this.#database();
      if (there) return there;
      const { page, dayProperty } = newDailyNotes();
      const made = pages.create({ ...directlyIn(projectId), ...page }, by);
      keepDailyNotesIn(tx, { databaseId: made.id, dayProperty });
      db.afterWrite(() => this.#tell());
      return made;
    });
  }

  /** The note of a day, made if there is none; null without a Database for it that is there. */
  noteFor(day: Day, by: ChangedBy): Page | null {
    const { db, pages } = this.#options;
    return db.write(() => {
      const database = this.#database();
      if (!database) return null;
      const there = noteOf(db, day);
      if (there !== undefined) return pages.find(there)!;
      const { dayProperty } = dailyDatabase(db)!;
      return pages.create({ ...insideOf(database), ...newNote(day, dayProperty) }, by);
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
      const isThere = noteOf(db, day) !== undefined;
      const note = this.noteFor(day, by);
      if (!note) return null;
      const now = pages.read(note.id);
      // Nobody is in one that is made here, so its empty line goes.
      const steps = isThere ? [stepAtEnd(now, blocks)] : stepsBetween(now, withAtEnd(now, blocks));
      pages.together(by, (together) => together.write(note.id, steps));
      return pages.find(note.id)!;
    });
  }

  /** The Database that keeps them, unless it is in the Trash. */
  #database(): Page | undefined {
    const kept = dailyDatabase(this.#options.db);
    return kept && this.#options.pages.find(kept.databaseId);
  }

  /** Tells after each change of a stream, until this closes. One that falls behind starts over. */
  async #tellAfterEach(follow: (signal: AbortSignal) => AsyncIterable<unknown>): Promise<void> {
    const { signal } = this.#closing;
    while (!signal.aborted) for await (const _ of follow(signal)) this.#tell();
  }

  #tell(): void {
    const now = this.known();
    const { databaseId, todaysId } = this.#told;
    if (now.databaseId === databaseId && now.todaysId === todaysId) return;
    this.#told = now;
    this.stream.publish(now);
  }
}
