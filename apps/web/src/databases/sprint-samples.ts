// Four sprints for the stories of Databases, two weeks each, the third of which is the
// current one on `storyDay`.

import type { QueryClient } from "@tanstack/react-query";
import { samplePage } from "../pages/page-samples.ts";
import { pagesQuery } from "../pages/pages-query.ts";
import {
  idOf,
  property,
  rowAt,
  seedDatabase,
  seedListed,
  setupOf,
  type SampleRow,
} from "./database-samples.ts";

export const sprintsPage = samplePage(idOf("ba", 9500), "Sprints", 80, {
  database: true,
  icon: "🏁",
});
export const days = property(61, "Days", "date");
const shipped = property(62, "Shown on", "date");
const at = (number: number, title: string, from: string, to: string): SampleRow =>
  rowAt(number, title, { [days.id]: `${from}/${to}` }, sprintsPage);
export const fourSprints = [
  at(9501, "Sprint 16 Nov to 29 Nov", "2026-11-16", "2026-11-29"),
  at(9502, "Sprint 30 Nov to 13 Dec", "2026-11-30", "2026-12-13"),
  at(9503, "Sprint 14 Dec to 27 Dec", "2026-12-14", "2026-12-27"),
  at(9504, "Sprint 28 Dec to 10 Jan", "2026-12-28", "2027-01-10"),
] as const;
/** Which sprint a Task is in. */
export const sprint = property(63, "Sprint", "pages", {
  linksTo: sprintsPage.id,
  single: true,
  sprints: days.id,
});

/** Puts them where the window keeps what the server told, besides what is there. */
export function seedSprints(queryClient: QueryClient, rows: readonly SampleRow[] = fourSprints) {
  const setup = setupOf([days, shipped]);
  seedDatabase(queryClient, sprintsPage.id, setup, rows);
  seedListed(queryClient, sprintsPage, setup);
  queryClient.setQueryData(pagesQuery.queryKey, (pages = []) => [
    ...pages,
    sprintsPage,
    ...rows.map(({ page }) => page),
  ]);
}
