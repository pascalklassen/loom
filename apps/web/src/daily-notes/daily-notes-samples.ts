// Daily notes for the stories: their Database with a few days in it, some of which were
// skipped, and what the server answers when a story picks a Project or asks for today's.

import type { Page, TrashEntry } from "@loom/contract";
import { longDay, newProperty } from "@loom/databases";
import type { QueryClient } from "@tanstack/react-query";
import { todayQuery } from "../databases/database-query.ts";
import { seedDatabase, setupOf, storyDay, type SampleRow } from "../databases/database-samples.ts";
import { samplePage } from "../pages/page-samples.ts";
import { pagesQuery } from "../pages/pages-query.ts";
import { trashQuery } from "../trash/trash-query.ts";
import { dailyNotesQuery } from "./daily-notes-query.ts";

const id = (last: number) => `da000000-0000-4000-8000-${String(last).padStart(12, "0")}`;

export const notesDatabase: Page = samplePage(id(1), "Daily notes", 12, {
  icon: "🌤️",
  database: true,
  projectId: "docs",
});
const day = newProperty({ name: "Day", type: "date" }, 0, () => id(2));
const setup = setupOf([day], [{ name: "Newest first", sorts: [{ property: day.id, down: true }] }]);

const noteOf = (number: number, of: string, database = notesDatabase): SampleRow => ({
  page: samplePage(id(number), longDay(of), number, {
    parentId: database.id,
    projectId: database.projectId,
  }),
  values: { [day.id]: of },
});
/** Of the days before: the weekend was skipped. */
export const earlier: SampleRow[] = ["2026-12-14", "2026-12-11", "2026-12-10", "2026-12-08"].map(
  (of, index) => noteOf(20 + index, of),
);
export const today: SampleRow = noteOf(10, storyDay);

/** The Database in its Project with these days, and what the server says of them. */
export function seedDailyNotes(queryClient: QueryClient, rows: readonly SampleRow[] = earlier) {
  queryClient.setQueryData<Page[]>(pagesQuery.queryKey, (pages = []) => [
    ...pages,
    notesDatabase,
    ...rows.map(({ page }) => page),
  ]);
  seedDatabase(queryClient, notesDatabase.id, setup, rows);
  queryClient.setQueryData(dailyNotesQuery.queryKey, {
    databaseId: notesDatabase.id,
    todaysId: rows.includes(today) ? today.page.id : null,
  });
}

/** The same Database, deleted this morning with its days. */
export const notesGone: TrashEntry = {
  kind: "page",
  id: notesDatabase.id,
  at: new Date(2026, 11, 15, 8, 40).getTime(),
  by: { kind: "person" },
  pages: [notesDatabase, ...earlier.map(({ page }) => page)],
};
export function seedNotesInTheTrash(queryClient: QueryClient): void {
  seedDatabase(queryClient, notesDatabase.id, setup, earlier);
  queryClient.setQueryData<TrashEntry[]>(trashQuery.queryKey, [notesGone]);
  queryClient.setQueryData(dailyNotesQuery.queryKey, {
    databaseId: notesDatabase.id,
    todaysId: null,
  });
}

/** What the server answers when a Project is picked. */
export function keepDailyNotesIn(queryClient: QueryClient, input: unknown): Page {
  const { projectId } = input as { projectId: string };
  const made = { ...notesDatabase, id: id(3), projectId };
  seedDatabase(queryClient, made.id, setup);
  return made;
}

/** Today's note, made in the Database there is. */
export function openTodaysNote(queryClient: QueryClient): Page | null {
  const { databaseId, todaysId } = queryClient.getQueryData(dailyNotesQuery.queryKey)!;
  const pages = queryClient.getQueryData<Page[]>(pagesQuery.queryKey) ?? [];
  const there = pages.find((page) => page.id === todaysId);
  const database = pages.find((page) => page.id === databaseId);
  if (there || !database) return there ?? null;
  const note = noteOf(10, queryClient.getQueryData(todayQuery.queryKey)!, database);
  seedDatabase(queryClient, database.id, setup, [note, ...earlier]);
  return note.page;
}
