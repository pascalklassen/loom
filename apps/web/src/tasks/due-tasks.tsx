// What is due today or late, for Home, and the way to all the others.

import type { Day } from "@loom/contract";
import { isDueBy } from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Link } from "@tanstack/react-router";
import { allTasksLink } from "../shell/links.ts";
import { TaskRows } from "./task-rows.tsx";
import { useTasks, type ShownTask } from "./use-tasks.ts";

const openShown = 5;

interface Due {
  tasks: readonly ShownTask[];
  today: Day;
}

/** The first that are due or late; null while nothing is. */
export function useDueTasks(): Due | null {
  const known = useTasks();
  if (!known) return null;
  const { tasks, today } = known;
  const due = tasks.filter((task) => isDueBy(task.due, today));
  return due.length > 0 ? { tasks: firstOpen(due), today } : null;
}

export function DueTasks({ tasks, today }: Due) {
  return (
    <>
      <TaskRows label={t("tasks.today")} tasks={tasks} today={today} />
      <Button variant="ghost" size="sm" className="-ml-2.5 self-start touch:-ml-3.5" asChild>
        <Link {...allTasksLink}>{t("tasks.title")}</Link>
      </Button>
    </>
  );
}

/** The first that are still to do, with those between them that were done meanwhile. */
function firstOpen(due: readonly ShownTask[]): ShownTask[] {
  const shown: ShownTask[] = [];
  let left = openShown;
  for (const task of due) {
    if (left === 0) break;
    shown.push(task);
    if (!task.done) left -= 1;
  }
  return shown;
}
