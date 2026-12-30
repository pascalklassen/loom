// Quick notes for the stories: Databases that take Tasks and rows, and what the server answers.

import type {
  Day,
  Page,
  Property,
  QuickNote,
  QuickNoteAnswer,
  RowDatabase,
  TaskDatabase,
  TaskDatabases,
} from "@loom/contract";
import { longDay, newProperty } from "@loom/databases";
import type { QueryClient } from "@tanstack/react-query";
import { dailyNotesQuery } from "../daily-notes/daily-notes-query.ts";
import { openTodaysNote } from "../daily-notes/daily-notes-samples.ts";
import { todayQuery } from "../databases/database-query.ts";
import { samplePage } from "../pages/page-samples.ts";
import { pagesQuery } from "../pages/pages-query.ts";
import { taskDatabasesQuery } from "./task-databases-query.ts";

const taskDatabase = (
  last: number,
  projectName: string,
  title: string,
  hasDueDate: boolean,
): TaskDatabase => ({
  id: `0e000000-0000-4000-8000-00000000000${last}`,
  title,
  projectId: "docs",
  projectName,
  hasDueDate,
});
export const garden = taskDatabase(1, "Garden", "Jobs before winter", false);
export const moving = taskDatabase(2, "Moving", "Tasks", true);

let ids = 0;
const newId = () => `0f000000-0000-4000-8000-${String((ids += 1)).padStart(12, "0")}`;
const asked = (property: Parameters<typeof newProperty>[0], position: number): Property =>
  newProperty(property, position, newId);
const options = ["North bed", "South bed", "Greenhouse"].map((name, position) => ({
  id: newId(),
  name,
  position,
  deleted: false,
}));
export const height = asked({ name: "Height", type: "number" }, 0);
export const bed = asked({ name: "Bed", type: "choice", options }, 1);
export const planted = asked({ name: "Planted", type: "date" }, 2);
export const price = asked({ name: "Price", type: "number", look: "euro" }, 3);
export const watered = asked({ name: "Watered", type: "checkbox" }, 4);
export const from = asked({ name: "From", type: "text" }, 5);
const stage = asked({ name: "Stage", type: "status" }, 6);

const rowDatabase = (last: number, title: string, asks: Property[]): RowDatabase => ({
  id: `0e000000-0000-4000-8000-00000000000${last}`,
  title,
  projectId: "docs",
  projectName: "Garden",
  asks,
});
export const plants = rowDatabase(3, "Plants", [height, bed, planted]);
/** It asks for one of each type there is. */
export const seeds = rowDatabase(4, "Seeds to order", [from, price, planted, bed, stage, watered]);
/** Only the title. */
export const visitors = rowDatabase(5, "Visitors", []);

/** Where a Task and a row can go; the first of each got the last one. */
export function seedTaskDatabases(
  queryClient: QueryClient,
  databases: readonly TaskDatabase[] = [moving, garden],
  rows: readonly RowDatabase[] = [plants, seeds, visitors],
): void {
  queryClient.setQueryData(taskDatabasesQuery.queryKey, placesOf(databases, rows));
}

export const placesOf = (
  databases: readonly TaskDatabase[],
  rows: readonly RowDatabase[] = [plants, seeds, visitors],
): TaskDatabases => ({
  databases: databases.toSorted((a, b) => a.projectName.localeCompare(b.projectName)),
  last: databases[0]?.id ?? null,
  rows: { databases: [...rows], last: rows[0]?.id ?? null },
});

const dayOf = (at: Date): Day =>
  [at.getFullYear(), at.getMonth() + 1, at.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");

/** The note there is of a day before today. */
function noteOfDay(queryClient: QueryClient, day: Day): { page: Page; day: Day } | undefined {
  if (day === queryClient.getQueryData(todayQuery.queryKey)) return undefined;
  const { databaseId } = queryClient.getQueryData(dailyNotesQuery.queryKey)!;
  const pages = queryClient.getQueryData(pagesQuery.queryKey) ?? [];
  if (!pages.some(({ id }) => id === databaseId)) return undefined;
  const page = pages.find(
    ({ parentId, title }) => parentId === databaseId && title === longDay(day),
  );
  return page && { page, day };
}

/** What the server answers: a note goes into that of its day, if there is a Database for them. */
export function writeQuickNote(queryClient: QueryClient, input: unknown): QuickNoteAnswer {
  const { id, text, task, row, writtenAt } = input as QuickNote;
  if (task || row) {
    const page = samplePage(id, text.split("\n")[0]!, 0, { projectId: "docs" });
    return { outcome: "written", page, day: null };
  }
  const before = noteOfDay(queryClient, dayOf(new Date(writtenAt)));
  if (before) return { outcome: "written", ...before };
  const page = openTodaysNote(queryClient);
  if (page) {
    return { outcome: "written", page, day: queryClient.getQueryData(todayQuery.queryKey)! };
  }
  const wasPicked = queryClient.getQueryData(dailyNotesQuery.queryKey)!.databaseId !== null;
  return { outcome: "asks", asks: wasPicked ? "daily-notes" : "project" };
}
