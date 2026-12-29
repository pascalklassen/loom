// The open Tasks of every Database, for "All tasks" and Home. What is one depends on
// many things (a value, a move, the Trash, a Workspace that closes), so no change works
// out by itself what it does to the list: after any of them one query reads it again,
// while someone looks, and what is another since then is passed on. With thousands of
// Tasks that query takes long, so it runs for no change that can't matter, and once for
// those that come one right after another.

import {
  workspaceStateFacts,
  type Day,
  type ListedTask,
  type OpenTasksDelta,
  type OpenTasks as OpenTaskList,
  type PageEdit,
  type WorkspaceState,
} from "@loom/contract";
import type { Database } from "../db/database.ts";
import { LiveStream } from "../live-stream.ts";
import type { PageChanged, Pages } from "../pages/pages.ts";
import { pageInTemplate, pageInTrash, propertyIdInTrash } from "../trash/trash-table.ts";
import { propertyOf, statusesOf } from "./database-table.ts";

interface TaskRow {
  page: string;
  database_id: string;
  /** This and `due` as the row holds them: JSON. */
  status: string;
  due: string | null;
  done: number;
}

/** A window that was away for longer takes the whole list again. */
const deltasKept = 256;

/** How long a change waits for others, to be told together with them. */
const gatherMs = 200;

export class OpenTasks {
  readonly #db: Database;
  readonly #stream: LiveStream<OpenTaskList, OpenTasksDelta>;
  /** What those who look know: the open ones, and those that were open and are done now. */
  #told = new Map<string, TaskRow>();
  #toldStatuses = "[]";
  #timer: ReturnType<typeof setTimeout> | null = null;

  constructor({ db, pages, changesWith }: OpenTasksOptions) {
    this.#db = db;
    this.#stream = new LiveStream({
      snapshot: () => ({
        statuses: this.#statuses(),
        tasks: [...this.#told.values()].filter(({ done }) => !done).map(listed),
      }),
      capacity: deltasKept,
    });
    pages.onChanged((changed) => {
      if (this.#concerns(changed)) this.#lookSoon();
    });
    for (const each of changesWith) each.onPublished(() => this.#lookSoon());
  }

  /** The open Tasks, then each change to them. */
  async *follow(resumeFrom: string | undefined, signal?: AbortSignal) {
    // While nobody looked, nothing was read. This runs when the first event is asked for,
    // at one with the subscription: what changed before that is in the list.
    this.#look();
    yield* this.#stream.follow(resumeFrom, signal);
  }

  /** Reads nothing more. */
  close(): void {
    if (this.#timer !== null) clearTimeout(this.#timer);
    this.#timer = null;
  }

  /** Whether these can make a Task another. Of its values the list has its Status and a Date. */
  #concerns(changed: readonly PageChanged[]): boolean {
    if (changed.some(({ edit }) => concerns.has(edit.type))) return true;
    const filledIn = new Set(
      changed.flatMap(({ edit }) => (edit.type === "value" ? [edit.property] : [])),
    );
    return [...filledIn].some((id) => {
      const type = propertyOf(this.#db, id)?.property.type;
      return type === "status" || type === "date";
    });
  }

  /** Once for all that changes together, or shortly after. */
  #lookSoon(): void {
    if (this.#timer !== null || this.#stream.subscriberCount === 0) return;
    this.#timer = setTimeout(() => {
      this.#timer = null;
      this.#look();
    }, gatherMs);
    this.#timer.unref();
  }

  #look(): void {
    const now = new Map(this.#read().map((row) => [row.page, row]));
    const statuses = this.#statuses();
    const before = this.#told;
    const tasks = [...now.values()].filter((row) => !isSame(before.get(row.page), row));
    const gone = [...before.keys()].filter((page) => !now.has(page));
    const others = JSON.stringify(statuses) !== this.#toldStatuses;
    if (!others && tasks.length === 0 && gone.length === 0) return;
    this.#told = now;
    this.#toldStatuses = JSON.stringify(statuses);
    this.#stream.publish({ ...(others ? { statuses } : {}), tasks: tasks.map(listed), gone });
  }

  /** The open ones, and those that were told of whether or not they are done. */
  #read(): TaskRow[] {
    return this.#db.all<TaskRow>(
      // CROSS JOIN: from the Statuses to the rows, never through all values there are.
      `WITH done AS MATERIALIZED (
         SELECT properties.id AS property_id, json_quote(each.value ->> 'id') AS value
         FROM properties, json_each(properties.setup, '$.options') AS each
         WHERE properties.type = 'status' AND each.value ->> 'part' = 'done'
       )
       SELECT pages.id AS page, pages.parent_id AS database_id, held.value AS status,
         dates.value AS due, (held.property_id, held.value) IN done AS done
       FROM properties AS statuses
       JOIN databases ON databases.page_id = statuses.database_id
       CROSS JOIN property_values AS held ON held.property_id = statuses.id
       CROSS JOIN pages ON pages.id = held.page_id AND pages.parent_id = statuses.database_id
       LEFT JOIN properties AS due ON due.id = databases.setup ->> 'dueDate'
         AND due.type = 'date' AND due.taken_back = 0 AND NOT ${propertyIdInTrash("due.id")}
       LEFT JOIN property_values AS dates ON dates.property_id = due.id AND dates.page_id = pages.id
       WHERE statuses.type = 'status' AND statuses.taken_back = 0 AND NOT ${propertyIdInTrash("statuses.id")}
         AND ((held.property_id, held.value) NOT IN done
           OR pages.id IN (SELECT value FROM json_each(?)))
         AND NOT ${pageInTrash} AND NOT (${pageInTemplate})
         AND (pages.workspace_id IS NULL OR pages.workspace_id NOT IN (
           SELECT id FROM workspaces WHERE state IN (SELECT value FROM json_each(?))))`,
      JSON.stringify([...this.#told.keys()]),
      JSON.stringify(ended),
    );
  }

  #statuses(): OpenTaskList["statuses"] {
    return statusesOf(this.#db);
  }
}

export interface OpenTasksOptions {
  db: Database;
  pages: Pick<Pages, "onChanged">;
  /** What else a Task comes or goes with. */
  changesWith: readonly { onPublished: (listener: () => void) => void }[];
}

/** The changes to Pages that can make a Task another whatever they say. */
const concerns: ReadonlySet<PageEdit["type"]> = new Set(["made", "moved", "setup"]);

const ended = Object.keys(workspaceStateFacts).filter(
  (state) => workspaceStateFacts[state as WorkspaceState].ended,
);

const listed = ({ page, database_id, status, due }: TaskRow): ListedTask => ({
  page,
  databaseId: database_id,
  status: JSON.parse(status) as string,
  due: due === null ? null : (JSON.parse(due) as Day),
});

const isSame = (before: TaskRow | undefined, now: TaskRow): boolean =>
  before?.status === now.status && before.due === now.due && before.database_id === now.database_id;
