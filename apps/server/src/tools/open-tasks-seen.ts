// The open Tasks of all Databases at once, as far as one Session sees them: what the
// person has under All tasks, for Claude's Find.

import { rowsIn, type Day, type Page, type StatusPart } from "@loom/contract";
import {
  dueDateOf,
  fits,
  isDone,
  optionOf,
  statusOf,
  taskGroupOf,
  tasksInOrder,
} from "@loom/databases";
import type { KnownValues } from "./known-pages.ts";
import type { Places } from "./place.ts";
import { knownValues, linksSeen, valueInList } from "./row-values.ts";
import type { SessionTools } from "./session-tools.ts";
import { goesByUnseen } from "./sight.ts";

interface TaskSeen {
  page: Page;
  /** ": Doing, due 2027-01-05 (overdue)" */
  about: string;
  /** What that says it holds. */
  values: KnownValues;
  due: string | null;
  part: StatusPart;
  place: readonly [number, number];
}

/**
 * Those among these Pages, the first due first. Those of closed Workspaces and of Templates
 * are left out, as they are for the person. `undated` is how many more there are whose day
 * goes by what the Session doesn't see, so that whether they fit can't be said.
 */
export function openTasksSeen(
  { sight, databases, today }: Pick<SessionTools, "sight" | "databases" | "today">,
  among: readonly Page[],
  { from, to, places }: { from?: Day | undefined; to?: Day | undefined; places: Places },
): { tasks: TaskSeen[]; undated: number } {
  const seen = sight.pages();
  const sees = sight.seeing();
  const linkOf = linksSeen(sight);
  const asked = new Set(among.map(({ id }) => id));
  const tasks: TaskSeen[] = [];
  let undated = 0;
  for (const [index, database] of seen.entries()) {
    if (!database.database || database.template !== undefined || places.isClosed(database)) {
      continue;
    }
    const rows = rowsIn(seen, database).filter(({ id }) => asked.has(id));
    if (rows.length === 0) continue;
    const held = databases.valuesOfRows(database.id);
    const worked = databases.workedOut(database.id, { sees, held });
    const status = worked && statusOf(worked.setup);
    if (!status) continue;
    const { setup, valuesOf } = worked;
    const due = dueDateOf(setup);
    const told = { ...setup, properties: [status, ...(due ? [due] : [])] };
    for (const [at, page] of rows.entries()) {
      const values = valuesOf(page.id);
      if (isDone(setup, values)) continue;
      const day = (due && values[due.id]) ?? null;
      if (from !== undefined || to !== undefined) {
        if (due && goesByUnseen(worked, due.id, [page])) undated += 1;
        if (!fits(day, { from, to })) continue;
      }
      const option = optionOf(status, values[status.id]);
      const when = due ? valueInList(worked, due, page.id, linkOf) : "";
      const late = taskGroupOf(String(day), today()) === "overdue" ? " (overdue)" : "";
      tasks.push({
        page,
        about: `: ${option?.name ?? "no status"}${when ? `, due ${when}${late}` : ""}`,
        values: knownValues(told, held.get(page.id) ?? {}, { cut: true }),
        due: typeof day === "string" ? day : null,
        part: option?.part ?? "todo",
        place: [index, at],
      });
    }
  }
  return { tasks: tasksInOrder(tasks), undated };
}
