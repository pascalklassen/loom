// Quick notes: a few words that go to the end of the note of the day they were written,
// with the time in front, or become a Task or a row. Each is written once, however often a device
// sends it: that it was, and where it went, is kept with it, in one transaction.

import {
  insideOf,
  maxPageTitle,
  outsideTemplates,
  type Page,
  type QuickMisfit,
  type QuickNote,
  type QuickNoteAnswer,
  type QuickRow,
  type RowDatabase,
  type StoredValue,
  type TaskDatabases,
} from "@loom/contract";
import { t } from "@loom/language";
import { dueDateOf, propertiesOf, quickEntryOf, readQuickValue, statusOf } from "@loom/databases";
import { fileAsBlock, linesAsBlocks } from "@loom/pages";
import { docOf } from "@loom/pages/markdown";
import type { DailyNotes } from "../daily-notes/daily-notes.ts";
import { setupOf } from "../databases/database-table.ts";
import type { Database } from "../db/database.ts";
import { LiveStream } from "../live-stream.ts";
import type { ChangedBy, PageChanged, Pages } from "../pages/pages.ts";
import type { Projects } from "../projects/projects.ts";
import { titleInWords } from "../pages/title-in-words.ts";
import { forThePerson } from "../settings/for-the-person.ts";
import { dayAt } from "../today.ts";
import type { Trash } from "../trash/trash.ts";

export interface QuickNotesOptions {
  db: Database;
  pages: Pages;
  projects: Projects;
  trash: Trash;
  dailyNotes: DailyNotes;
  now: () => number;
}

type Written = Extract<QuickNoteAnswer, { outcome: "written" }>;

export class QuickNotes {
  /** Where a Task or a row can go (`taskDatabases`). */
  readonly stream: LiveStream<TaskDatabases, TaskDatabases>;
  readonly #options: QuickNotesOptions;
  /** That, as it was told last. */
  #told: string;

  constructor(options: QuickNotesOptions) {
    const { pages, projects, trash, dailyNotes } = options;
    this.#options = options;
    this.#told = JSON.stringify(this.taskDatabases());
    this.stream = new LiveStream({ snapshot: () => this.taskDatabases() });
    pages.onChanged((changed) => {
      if (changed.some((each) => this.#isOfDatabases(each))) this.#tell();
    });
    for (const { stream } of [projects.live, trash.live, dailyNotes]) {
      stream.onPublished(() => this.#tell());
    }
  }

  /** Writes one, unless it was already: then it answers with where that went. */
  write(note: QuickNote, by: ChangedBy): QuickNoteAnswer {
    const { db, now } = this.#options;
    return db.write((tx) => {
      const before = this.#before(note.id);
      if (before) return before;
      const answer = this.#made(note, by);
      if (answer.outcome === "asks") return answer;
      tx.run(
        `INSERT INTO quick_notes (id, page_id, day, database_id, as_row, taken_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        note.id,
        answer.page!.id,
        answer.day,
        (note.task ?? note.row)?.databaseId ?? null,
        note.row ? 1 : 0,
        now(),
      );
      if (note.task || note.row) db.afterWrite(() => this.#tell());
      return answer;
    });
  }

  #made(note: QuickNote, by: ChangedBy): QuickNoteAnswer {
    if (note.task) return this.#asTask(note, note.task, by);
    if (note.row) return this.#asRow(note, note.row, by);
    return this.#asNote(note, by);
  }

  /**
   * The Databases whose rows are Tasks, and all that take rows, each with the one that got
   * the last of a quick note's. The daily notes' is none of them: a day has one note.
   */
  taskDatabases(): TaskDatabases {
    const { db, pages, projects, dailyNotes } = this.#options;
    const names = new Map(projects.list().map(({ id, name }) => [id, name]));
    const notes = dailyNotes.known().databaseId;
    const all = outsideTemplates(pages.list()).flatMap((page) => {
      const setup = page.database ? setupOf(db, page.id) : null;
      if (!setup) return [];
      const { id, projectId } = page;
      const projectName = names.get(projectId) ?? "";
      return [
        {
          about: { id, title: forThePerson(db, () => titleInWords(page)), projectId, projectName },
          setup,
        },
      ];
    });
    all.sort(
      ({ about: a }, { about: b }) =>
        a.projectName.localeCompare(b.projectName) || a.title.localeCompare(b.title),
    );
    const tasks = all.flatMap(({ about, setup }) =>
      statusOf(setup) ? [{ ...about, hasDueDate: dueDateOf(setup) !== undefined }] : [],
    );
    const rows = all.flatMap(({ about, setup }): RowDatabase[] =>
      about.id === notes ? [] : [{ ...about, asks: quickEntryOf(setup) }],
    );
    return {
      databases: tasks,
      last: this.#lastOf(tasks, false),
      rows: { databases: rows, last: this.#lastOf(rows, true) },
    };
  }

  /** Which of these got the last Task, or the last row, of a quick note's. */
  #lastOf(databases: readonly { id: string }[], asRow: boolean): string | null {
    const used = this.#options.db
      .all<{ id: string }>(
        `SELECT database_id AS id FROM quick_notes WHERE database_id IS NOT NULL AND as_row = ?
         GROUP BY database_id ORDER BY max(taken_at) DESC, max(rowid) DESC`,
        asRow ? 1 : 0,
      )
      .find((each) => databases.some(({ id }) => id === each.id));
    return used?.id ?? null;
  }

  /** Whether it may change which Databases take Tasks and rows, what they ask for, or their names. */
  #isOfDatabases({ page, edit }: PageChanged): boolean {
    switch (edit.type) {
      case "steps":
      case "icon":
      case "style":
      case "value":
        return false;
      case "made":
      case "title":
        return page.database;
      default:
        // What is moved takes along the Databases inside it.
        return true;
    }
  }

  #tell(): void {
    const now = this.taskDatabases();
    const told = JSON.stringify(now);
    if (told === this.#told) return;
    this.#told = told;
    this.stream.publish(now);
  }

  #before(id: string): Written | undefined {
    const { db, pages } = this.#options;
    const row = db.get<{ pageId: string; day: string | null }>(
      "SELECT page_id AS pageId, day FROM quick_notes WHERE id = ?",
      id,
    );
    return row && { outcome: "written", page: pages.find(row.pageId) ?? null, day: row.day };
  }

  #asNote({ writtenAt, text, files }: QuickNote, by: ChangedBy): QuickNoteAnswer {
    const { dailyNotes, now } = this.#options;
    // A device whose clock is ahead writes in no day that has yet to come.
    const at = Math.min(writtenAt, now());
    const day = dayAt(at);
    const blocks = [...linesAsBlocks(`${timeAt(at)} ${text.trim()}`), ...files.map(fileAsBlock)];
    const page = dailyNotes.addTo(day, blocks, by);
    if (page) return { outcome: "written", page, day };
    const wasPicked = dailyNotes.known().databaseId !== null;
    return { outcome: "asks", asks: wasPicked ? "daily-notes" : "project" };
  }

  #asTask(
    note: QuickNote,
    { databaseId, due }: NonNullable<QuickNote["task"]>,
    by: ChangedBy,
  ): QuickNoteAnswer {
    const { db, pages } = this.#options;
    const database = pages.find(databaseId);
    const setup = setupOf(db, databaseId);
    if (!database || !setup || !statusOf(setup)) return { outcome: "asks", asks: "database" };
    // One that a Formula gives can't be set, and is none in a setup as it is kept.
    const dueDate = dueDateOf(setup);
    if (due !== null && !dueDate) return { outcome: "asks", asks: "due-date" };
    const values = due !== null ? { [dueDate!.id]: due } : {};
    return this.#rowIn(database, note, values, by);
  }

  #asRow(note: QuickNote, { databaseId, values }: QuickRow, by: ChangedBy): QuickNoteAnswer {
    const { db, pages, dailyNotes, now } = this.#options;
    const database = pages.find(databaseId);
    const setup = setupOf(db, databaseId);
    if (!database || !setup || dailyNotes.known().databaseId === databaseId) {
      return { outcome: "asks", asks: "database" };
    }
    const there = new Map(propertiesOf(setup).map((property) => [property.id, property]));
    const today = dayAt(Math.min(note.writtenAt, now()));
    const read: Record<string, StoredValue | null> = {};
    const misfits: QuickMisfit[] = [];
    for (const each of values) {
      const property = there.get(each.property);
      if (each.words.trim() === "") {
        // The person took the day out, so none comes by itself.
        if (property?.type === "date") read[each.property] = null;
        continue;
      }
      const is = property
        ? forThePerson(db, () => readQuickValue(property, each, today))
        : { trouble: forThePerson(db, () => t("refused.databases.itsGone")) };
      if ("trouble" in is) misfits.push({ ...each, why: is.trouble });
      else if (is.value !== null) read[each.property] = is.value;
    }
    if (misfits.length > 0) return { outcome: "asks", asks: "values", misfits };
    return this.#rowIn(database, note, read, by);
  }

  /** Makes the row: the first line is its title, the others and the files its text. */
  #rowIn(
    database: Page,
    { text, files }: QuickNote,
    values: Record<string, StoredValue | null>,
    by: ChangedBy,
  ): QuickNoteAnswer {
    const [first = "", ...rest] = text.trim().split(/\r\n?|\n/);
    const title = first.trim().slice(0, maxPageTitle).toWellFormed();
    // A line that is too long for a title is there whole in the text.
    const isCut = title.length < first.trim().length;
    const blocks = [
      ...linesAsBlocks((isCut ? [first, ...rest] : rest).join("\n")),
      ...files.map(fileAsBlock),
    ];
    // As any new row: its status is the first under To do, and what it says goes after
    // the Template that every new row starts from.
    const page = this.#options.pages.create(
      {
        ...insideOf(database),
        title,
        addsToTemplate: true,
        ...(blocks.length > 0 ? { doc: docOf(blocks) } : {}),
        ...(Object.keys(values).length > 0 ? { values } : {}),
      },
      by,
    );
    return { outcome: "written", page, day: null };
  }
}

/** "14:05", in the computer's own time zone, as its days are. */
function timeAt(moment: number): string {
  const at = new Date(moment);
  return [at.getHours(), at.getMinutes()].map((part) => String(part).padStart(2, "0")).join(":");
}
