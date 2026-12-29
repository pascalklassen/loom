// What the stories of Databases share: the app at the jobs in the garden, with the
// rows and Properties a story asks for, and the ways to its names and values.

import type { Page, Property } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { within } from "storybook/test";
import { databaseQuery } from "../src/databases/database-query.ts";
import {
  databasePage,
  eachType,
  seedDatabase,
  setupOf,
  tenRows,
  type SampleRow,
} from "../src/databases/database-samples.ts";
import { samplePage } from "../src/pages/page-samples.ts";
import { pagesQuery } from "../src/pages/pages-query.ts";
import { appAt } from "./app-at.ts";
import type { Canvas, Loaded } from "./page-story.ts";
import { seedSidebar } from "./sidebar-data.ts";

export const phone = { viewport: { value: "phone" } };
export const body = (): Canvas => within(document.body);
const readingList = samplePage("9a000000-0000-4000-8000-0000000000aa", "Reading list", 9000);

/** The app at the Database, or at one of its rows. */
export function gardenJobs({
  rows = tenRows,
  properties = eachType,
  at = databasePage,
  known = true,
  workspaceId = null,
  linked = false,
  others = [],
}: {
  rows?: SampleRow[];
  properties?: readonly Property[];
  at?: Page;
  /** Whether the server has told what is in the Database. */
  known?: boolean;
  /** Where the Database is, if in a Workspace. */
  workspaceId?: string | null;
  /** Whether another Page links to the Database. */
  linked?: boolean;
  /** Pages there are besides. */
  others?: readonly Page[];
} = {}) {
  return {
    ...appAt(`/pages/${at.id}`),
    beforeEach: ({ loaded }: { loaded: Loaded }) => {
      const queryClient = loaded.queryClient as QueryClient;
      const undo = seedSidebar(queryClient);
      queryClient.setQueryData(pagesQuery.queryKey, [
        { ...readingList, linksTo: linked ? [databasePage.id] : [] },
        ...others,
        ...[databasePage, ...rows.map(({ page }) => page)].map((page) => ({
          ...page,
          workspaceId,
        })),
      ]);
      if (known) seedDatabase(queryClient, databasePage.id, setupOf(properties), rows);
      return undo;
    },
  };
}

export const known = (loaded: Loaded, id = databasePage.id) =>
  (loaded.queryClient as QueryClient).getQueryData(databaseQuery(id).queryKey)!;
export const valueOf = (loaded: Loaded, row: SampleRow, property: Property) =>
  known(loaded).rows.find(({ page }) => page === row.page.id)?.values[property.id];
export const table = (canvas: Canvas) => canvas.findByRole("table");
export const names = (canvas: Canvas) => canvas.findByRole("group", { name: "Properties" });
export const nameIn = async (canvas: Canvas, name: string) =>
  within(await names(canvas)).getByRole("button", { name });
export const value = (canvas: Canvas, label: string) =>
  canvas.findByRole("button", { name: new RegExp(`^${label}: `) });
export const rowTitles = (canvas: Canvas) =>
  canvas.getAllByRole("rowheader").map((each: HTMLElement) => each.textContent);
