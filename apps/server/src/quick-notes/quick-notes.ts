// Quick notes: a few words that go to the end of the note of the day they were written,
// with the time in front, or become a Task. Each is written once, however often a device
// sends it: that it was, and where it went, is kept with it, in one transaction.

import {
  insideOf,
  maxPageTitle,
  outsideTemplates,
  pageTitle,
  type QuickNote,
  type QuickNoteAnswer,
  type TaskDatabases,
} from "@loom/contract";
import { dueDateOf, statusOf } from "@loom/databases";
import { fileAsBlock, linesAsBlocks } from "@loom/pages";
import { docOf } from "@loom/pages/markdown";
import type { DailyNotes } from "../daily-notes/daily-notes.ts";
import { setupOf } from "../databases/database-table.ts";
import type { Database } from "../db/database.ts";
import { LiveStream, tellAfterEach } from "../live-stream.ts";
import type { ChangedBy, PageChanged, Pages } from "../pages/pages.ts";
import type { Projects } from "../projects/projects.ts";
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
  /** Where a Task can go (`taskDatabases`). */
  readonly stream: LiveStream<TaskDatabases, TaskDatabases>;
  readonly #options: QuickNotesOptions;
  readonly #closing = new AbortController();
  /** That, as it was told last. */
  #told: string;

  constructor(options: QuickNotesOptions) {
    const { pages, projects, trash } = options;
    this.#options = options;
    this.#told = JSON.stringify(this.taskDatabases());
    this.stream = new LiveStream({ snapshot: () => this.taskDatabases() });
    pages.onChanged((changed) => {
      if (changed.some((each) => this.#isOfDatabases(each))) this.#tell();
    });
    const { signal } = this.#closing;
    for (const { stream } of [projects.live, trash.live]) {
      void tellAfterEach(stream, signal, () => this.#tell());
    }
  }

  close(): void {
    this.#closing.abort();
  }

  /** Writes one, unless it was already: then it answers with where that went. */
  write(note: QuickNote, by: ChangedBy): QuickNoteAnswer {
    const { db, now } = this.#options;
    return db.write((tx) => {
      const before = this.#before(note.id);
      if (before) return before;
      const answer = note.task ? this.#asTask(note, note.task, by) : this.#asNote(note, by);
      if (answer.outcome === "asks") return answer;
      tx.run(
        "INSERT INTO quick_notes (id, page_id, day, database_id, taken_at) VALUES (?, ?, ?, ?, ?)",
        note.id,
        answer.page!.id,
        answer.day,
        note.task?.databaseId ?? null,
        now(),
      );
      if (note.task) db.afterWrite(() => this.#tell());
      return answer;
    });
  }

  /** The Databases whose rows are Tasks, and the one that got the last of a quick note's. */
  taskDatabases(): TaskDatabases {
    const { db, pages, projects } = this.#options;
    const names = new Map(projects.list().map(({ id, name }) => [id, name]));
    const databases = outsideTemplates(pages.list()).flatMap((page) => {
      const setup = page.database ? setupOf(db, page.id) : null;
      if (!setup || !statusOf(setup)) return [];
      const { id, projectId } = page;
      const projectName = names.get(projectId) ?? "";
      const hasDueDate = dueDateOf(setup) !== undefined;
      return [{ id, title: pageTitle(page), projectId, projectName, hasDueDate }];
    });
    databases.sort(
      (a, b) => a.projectName.localeCompare(b.projectName) || a.title.localeCompare(b.title),
    );
    const used = db
      .all<{ id: string }>(
        `SELECT database_id AS id FROM quick_notes WHERE database_id IS NOT NULL
         GROUP BY database_id ORDER BY max(taken_at) DESC, max(rowid) DESC`,
      )
      .find((each) => databases.some(({ id }) => id === each.id));
    return { databases, last: used?.id ?? null };
  }

  /** Whether it may change which Databases take Tasks, or what they are called. */
  #isOfDatabases({ page, edit }: PageChanged): boolean {
    switch (edit.type) {
      case "steps":
      case "icon":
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
    { text, files }: QuickNote,
    { databaseId, due }: NonNullable<QuickNote["task"]>,
    by: ChangedBy,
  ): QuickNoteAnswer {
    const { db, pages } = this.#options;
    const database = pages.find(databaseId);
    const setup = setupOf(db, databaseId);
    if (!database || !setup || !statusOf(setup)) return { outcome: "asks", asks: "database" };
    const dueDate = dueDateOf(setup);
    if (due !== null && !dueDate) return { outcome: "asks", asks: "due-date" };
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
    const page = pages.create(
      {
        ...insideOf(database),
        title,
        ...(blocks.length > 0 ? { doc: docOf(blocks), addsToTemplate: true } : {}),
        ...(due !== null ? { values: { [dueDate!.id]: due } } : {}),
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
