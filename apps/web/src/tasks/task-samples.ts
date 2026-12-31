// Open Tasks for the stories: the jobs in the garden and those for a release, each a
// Database with a Status and a Project of its own, by hand, put where the window keeps
// what the server told it. The day is `storyDay`, 15 December 2026.

import type { ListedTask, OpenTasksDelta, Page, Property } from "@loom/contract";
import { withTasksChanged } from "@loom/databases";
import type { QueryClient } from "@tanstack/react-query";
import { databasePage, optionIn, picked } from "../databases/database-samples.ts";
import { samplePage } from "../pages/page-samples.ts";
import { pagesQuery } from "../pages/pages-query.ts";
import { openTasksQuery } from "./open-tasks-query.ts";

const idOf = (number: number) => `ba000000-0000-4000-8000-${String(number).padStart(12, "0")}`;

const release: Page = samplePage(idOf(8999), "Release 1.0", 5, {
  database: true,
  projectId: "docs",
});
const progress: Property = {
  ...picked.state,
  id: "0b000000-0000-4000-8000-000000000099",
  name: "Status",
  options: [
    { name: "To do", part: "todo" as const },
    { name: "In progress", part: "doing" as const },
    { name: "Done", part: "done" as const },
  ].map((each, position) => ({
    ...each,
    id: `0a000000-0000-4000-8000-00000000990${position}`,
    position,
    deleted: false,
  })),
};

/** The two Databases, each with its Status. */
export const garden = { page: databasePage, status: picked.state };
export const work = { page: release, status: progress };
type Where = typeof garden;

export interface SampleTask {
  page: Page;
  where: Where;
  due: string | null;
  /** By its name. */
  status: string;
}

/** A row of one of them; without a `status` it hasn't been begun. */
export const task = (
  number: number,
  title: string,
  where: Where,
  due: string | null,
  { status = where.status.options![0]!.name, ...more }: Partial<Page> & { status?: string } = {},
): SampleTask => ({
  page: samplePage(idOf(8000 + number), title, number, {
    projectId: where.page.projectId,
    parentId: where.page.id,
    position: number,
    ...more,
  }),
  where,
  due,
  status,
});

/** In no order: the list puts them in one. */
export const someTasks = [
  task(1, "Sow broad beans", garden, null),
  task(2, "Lay the new path, from the gate to the shed", garden, "2027-03-20"),
  task(3, "Mend the fence", garden, "2026-12-15"),
  task(4, "Order seed potatoes", garden, "2026-12-15", { status: "Under way", icon: "🥔" }),
  task(5, "Fix the water butt", garden, "2026-12-14", { status: "Waiting for parts" }),
  task(6, "Clean out the greenhouse, and wash the panes inside and out", garden, "2026-12-14"),
  task(7, "Plan the beds", garden, "2026-12-22T09:00/2026-12-22T10:30"),
  task(8, "Sharpen the shears", garden, "2026-12-23/2026-12-26"),
  task(9, "Write the release notes", work, "2026-12-12", { status: "In progress" }),
  task(10, "Record a short tour", work, "2026-12-16"),
  task(11, "Ask three people to try it", work, null, { status: "In progress" }),
] as const satisfies SampleTask[];

/** Seven that are due by `storyDay`, and one that isn't. */
export const sevenDue = [
  ...someTasks.slice(2, 6),
  someTasks[8],
  task(12, "Turn the compost", garden, "2026-12-15"),
  task(13, "Answer the first bug report", work, "2026-12-15", { status: "In progress" }),
  someTasks[6],
];

const listed = ({ page, where, due, status }: SampleTask): ListedTask => ({
  page: page.id,
  databaseId: where.page.id,
  status: optionIn(where.status, status).id,
  due,
});

/** Puts them where the window keeps them. */
export function seedTasks(queryClient: QueryClient, tasks: readonly SampleTask[]): void {
  queryClient.setQueryData(pagesQuery.queryKey, [
    garden.page,
    work.page,
    ...tasks.map(({ page }) => page),
  ]);
  queryClient.setQueryData(openTasksQuery.queryKey, {
    statuses: [garden, work].map(({ page, status }) => ({ databaseId: page.id, status })),
    tasks: tasks.map(listed),
  });
}

/** The server tells that these are others now, as when another window changed them. */
export function tellTasks(
  queryClient: QueryClient,
  tasks: readonly SampleTask[],
  more: Partial<OpenTasksDelta> = {},
): void {
  queryClient.setQueryData(
    openTasksQuery.queryKey,
    (list) => list && withTasksChanged(list, { tasks: tasks.map(listed), gone: [], ...more }),
  );
}
