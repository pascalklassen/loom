// The open Tasks as a page shows them, in their order. One that is done while the page
// is open stays where it was until the person leaves, whoever did it, and the one they
// are at stays there too.

import {
  pagesFromTheTop,
  type Day,
  type Page,
  type Project,
  type Property,
  type StatusPart,
  type Workspace,
} from "@loom/contract";
import { optionOf, tasksInOrder } from "@loom/databases";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useAhead, useToday } from "../databases/database-query.ts";
import { useStayingRow } from "../databases/use-staying-row.ts";
import { usePages } from "../pages/pages-query.ts";
import { useProjects } from "../projects/projects-query.ts";
import { useSettings } from "../settings/settings-query.ts";
import { orderWorkspaces } from "../workspaces/workspace-order.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { openTasksQuery, withStatus } from "./open-tasks-query.ts";

export interface ShownTask {
  row: Page;
  project: Project;
  /** The Status of its Database, and which of its values the Task has. */
  status: Property;
  value: string;
  due: Day | null;
  done: boolean;
}

/** What all the lists of open Tasks on a page are together, as a View is, to the row one is at. */
export const openTasksView = "open Tasks";

/** Undefined until all of it is known. */
export function useTasks(): { tasks: ShownTask[]; today: Day } | undefined {
  const today = useToday();
  const known = useOpenTasks();
  const places = usePlaces();
  /** What each Task counted as when it was last seen open, on this visit. */
  const [open, setOpen] = useState<ReadonlyMap<string, StatusPart>>(new Map());
  const news = known?.filter(({ row, part }) => part !== "done" && open.get(row.id) !== part) ?? [];
  if (news.length > 0)
    setOpen(new Map([...open, ...news.map(({ row, part }) => [row.id, part] as const)]));

  const inOrder = useMemo(() => {
    const shown = (known ?? []).flatMap(({ part: now, ...task }) => {
      const part = now === "done" ? open.get(task.row.id) : now;
      const place = [places.get(task.row.parentId!) ?? places.size, task.row.position] as const;
      return part ? [{ ...task, part, done: now === "done", place }] : [];
    });
    return tasksInOrder(shown);
  }, [known, open, places]);
  const rows = useMemo(() => inOrder.map(({ row }) => row), [inOrder]);
  const { rows: listed } = useStayingRow(rows, rows, openTasksView);
  if (!known || !today) return undefined;
  const byRow = new Map(inOrder.map((task) => [task.row.id, task]));
  return { tasks: listed.map(({ id }) => byRow.get(id)!), today };
}

/** All that the server told of, with what this window just changed. */
function useOpenTasks(): (Omit<ShownTask, "done"> & { part: StatusPart })[] | undefined {
  const { data } = useQuery(openTasksQuery);
  const { changes } = useAhead();
  const pages = usePages();
  const projects = useProjects();
  return useMemo(() => {
    if (!data || !pages || !projects) return undefined;
    const { statuses, tasks } = changes.reduce(
      (list, { gives }) => (gives ? withStatus(list, gives) : list),
      data,
    );
    const statusOf = new Map(statuses.map(({ databaseId, status }) => [databaseId, status]));
    const pageOf = new Map(pages.map((page) => [page.id, page]));
    const projectOf = new Map(projects.map((project) => [project.id, project]));
    return tasks.flatMap(({ page, databaseId, status: value, due }) => {
      const row = pageOf.get(page);
      const project = row && projectOf.get(row.projectId);
      const status = statusOf.get(databaseId);
      // The lists come one by one, and one of them may not have heard of it yet.
      if (!project || !status || row.parentId !== databaseId) return [];
      return [{ row, project, status, value, due, part: optionOf(status, value)?.part ?? "todo" }];
    });
  }, [data, changes, pages, projects]);
}

/** Where each Database stands among all of them, as the tree has them. */
function usePlaces(): ReadonlyMap<string, number> {
  const pages = usePages();
  const projects = useProjects();
  const { data: workspaces } = useQuery(workspacesQuery);
  const order = useSettings()?.workspaceOrder;
  return useMemo(() => {
    const databases = pagesFromTheTop(pages ?? []).flatMap(({ page }) =>
      page.database ? [page] : [],
    );
    const inOrder = (projects ?? []).flatMap(({ id }) => {
      const own = databases.filter(({ projectId }) => projectId === id);
      const { live } = orderWorkspaces(ofProject(workspaces, id), order?.[id]);
      return [...live.map((workspace) => workspace.id), null].flatMap((holder) =>
        own.filter(({ workspaceId }) => workspaceId === holder),
      );
    });
    return new Map(inOrder.map(({ id }, index) => [id, index]));
  }, [pages, projects, workspaces, order]);
}

const ofProject = (workspaces: readonly Workspace[] = [], id: string) =>
  workspaces.filter(({ projectId }) => projectId === id);
