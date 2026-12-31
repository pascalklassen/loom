// The Tasks of every Database that aren't done: when each is due, and in which order
// they stand. What day it is, is the caller's to say.

import {
  spanOf,
  type DatabaseSetup,
  type Day,
  type OpenTasks,
  type OpenTasksDelta,
  type Property,
  type StatusPart,
} from "@loom/contract";
import { addDays } from "./days.ts";
import type { Gives } from "./formulas.ts";
import { plansDays } from "./values.ts";

/**
 * What says when a Database's Tasks are due: the marked Property, while it is there and its
 * values are days. A Formula's are only known in a setup with what each gives (`withGives`).
 */
export const dueDateOf = ({
  properties,
  dueDate,
}: Pick<DatabaseSetup, "properties" | "dueDate">): (Property & Gives) | undefined =>
  properties.find((each) => each.id === dueDate && !each.deleted && plansDays(each));

/** The groups they stand in, in this order. */
export const taskGroups = ["overdue", "today", "next-7-days", "later", "none"] as const;
export type TaskGroup = (typeof taskGroups)[number];

/** By what its Date holds: overdue once its last day is over, and today on any of its days. */
export function taskGroupOf(due: string | null, today: Day): TaskGroup {
  const span = spanOf(due);
  if (!span) return "none";
  if (span.to < today) return "overdue";
  if (span.from <= today) return "today";
  return span.from <= addDays(today, 7) ? "next-7-days" : "later";
}

/** Whether it is due today or overdue. */
export const isDueBy = (due: string | null, today: Day): boolean =>
  ["overdue", "today"].includes(taskGroupOf(due, today));

interface InOrder {
  due: string | null;
  /** What its status counts as. */
  part: StatusPart;
  /** Where its Database stands among the others, and where it stands in there. */
  place: readonly [number, number];
}

/** By date, those without one last; then what is begun; then in the person's own order. */
export const tasksInOrder = <Task extends InOrder>(tasks: readonly Task[]): Task[] =>
  tasks.toSorted(
    (a, b) =>
      compared(a.due ?? "~", b.due ?? "~") ||
      Number(b.part === "doing") - Number(a.part === "doing") ||
      a.place[0] - b.place[0] ||
      a.place[1] - b.place[1],
  );
const compared = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The list after one of its deltas. */
export function withTasksChanged({ statuses, tasks }: OpenTasks, delta: OpenTasksDelta): OpenTasks {
  const other = new Set([...delta.gone, ...delta.tasks.map(({ page }) => page)]);
  return {
    statuses: delta.statuses ?? statuses,
    tasks: [...tasks.filter(({ page }) => !other.has(page)), ...delta.tasks],
  };
}
