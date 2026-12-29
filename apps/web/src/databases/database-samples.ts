// Databases for the stories: what is set up in one and what its rows hold, by hand,
// put where the window keeps what the server told it.

import {
  type DatabaseSetup,
  type DatabaseSnapshot,
  type Page,
  type Property,
  type PropertyType,
  type RowValues,
} from "@loom/contract";
import { newSetup } from "@loom/databases";
import type { QueryClient } from "@tanstack/react-query";
import { samplePage } from "../pages/page-samples.ts";
import { databaseQuery, todayQuery } from "./database-query.ts";

/** The stories' day, a Tuesday. */
export const storyDay = "2026-12-15";

/** An id that says of what it is: Page, Property or View, in the order of a story. */
const idOf = (kind: "ba" | "0b" | "1e", number: number) =>
  `${kind}000000-0000-4000-8000-${String(number).padStart(12, "0")}`;

export const databasePage: Page = samplePage(idOf("ba", 9999), "Jobs in the garden", 10, {
  database: true,
});

const property = (number: number, name: string, type: PropertyType): Property => ({
  id: idOf("0b", number),
  position: number,
  name,
  type,
  deleted: false,
});
/** A Property of each type, and more of them for a wide table. */
export const jobs = {
  who: property(1, "Who", "text"),
  hours: property(2, "Hours", "number"),
  done: property(3, "Done", "checkbox"),
  due: property(4, "Due", "date"),
  tools: property(5, "Tools to bring", "text"),
  cost: property(6, "Cost", "number"),
  weather: property(7, "Needs dry weather", "checkbox"),
  started: property(8, "Started", "date"),
  where: property(9, "Where", "text"),
};
export const eachType = [jobs.who, jobs.hours, jobs.done, jobs.due];
export const nine = Object.values(jobs);

/** A setup of these Properties, all of them shown in its one table. */
export const setupOf = (properties: readonly Property[]): DatabaseSetup => ({
  properties: [...properties],
  views: [
    {
      id: idOf("1e", 1),
      position: 0,
      name: "Table",
      layout: "table",
      shown: properties.map(({ id }) => id),
    },
  ],
});

type Given = [title: string, who?: string, hours?: number, done?: boolean, due?: string];
const given: Given[] = [
  ["Prune the apple trees", "Robin", 3.5, true, "2026-12-05"],
  ["Mend the fence", "Kim", 6, false, "2026-12-15"],
  ["Order seed potatoes", "Robin", 0.5, false, "2026-12-16"],
  ["Clean out the greenhouse, and wash the panes inside and out", "Kim and Robin", 4],
  ["Turn the compost", undefined, 1, true, "2026-12-13"],
  ["Sharpen the shears", "Kim", undefined, false, "2026-12-22"],
  ["Lay the new path", "Robin", 12, false, "2027-03-20"],
  ["Fix the water butt", "Kim", 2, false, "2026-12-14"],
  ["Plan the beds", "Robin", 1.5, false, "2027-01-05"],
  ["Sow broad beans"],
];
const wider: RowValues[] = [
  {
    [jobs.tools.id]: "Loppers, saw, ladder",
    [jobs.cost.id]: 0,
    [jobs.weather.id]: true,
    [jobs.started.id]: "2026-12-01",
    [jobs.where.id]: "Orchard",
  },
  {
    [jobs.tools.id]: "Hammer, nails, two spare boards and the long spirit level",
    [jobs.cost.id]: 48.9,
    [jobs.weather.id]: true,
    [jobs.where.id]: "Along the lane",
  },
  { [jobs.cost.id]: 23.5, [jobs.where.id]: "Beds 3 and 4" },
];

export interface SampleRow {
  page: Page;
  values: RowValues;
}

const rowAt = (number: number, title: string, values: RowValues): SampleRow => ({
  page: samplePage(idOf("ba", number), title, number, {
    parentId: databasePage.id,
    position: number,
  }),
  values,
});

/** Ten rows, with a value of each type in most of them. */
export const tenRows: SampleRow[] = given.map(([title, who, hours, done, due], index) =>
  rowAt(index + 1, title, {
    ...(who ? { [jobs.who.id]: who } : {}),
    ...(hours === undefined ? {} : { [jobs.hours.id]: hours }),
    ...(done ? { [jobs.done.id]: true } : {}),
    ...(due ? { [jobs.due.id]: due } : {}),
    ...wider[index],
  }),
);

/** More than show at first. */
export const sixtyRows: SampleRow[] = Array.from({ length: 60 }, (_, index) =>
  rowAt(index + 1, `Bed ${index + 1}`, {
    [jobs.who.id]: index % 3 === 0 ? "Robin" : "Kim",
    [jobs.hours.id]: (index % 7) + 1,
  }),
);

/** Puts what the server tells of a Database where the window keeps it. */
export function seedDatabase(
  queryClient: QueryClient,
  pageId: string,
  setup: DatabaseSetup,
  rows: readonly SampleRow[] = [],
): void {
  queryClient.setQueryData<DatabaseSnapshot>(databaseQuery(pageId).queryKey, {
    setup,
    rows: rows.map(({ page, values }) => ({ page: page.id, values })),
  });
}

/** One that was just made. */
export const seedNewDatabase = (queryClient: QueryClient, pageId: string) =>
  seedDatabase(
    queryClient,
    pageId,
    newSetup([], () => crypto.randomUUID()),
  );

export const seedToday = (queryClient: QueryClient, day = storyDay) =>
  queryClient.setQueryData(todayQuery.queryKey, day);
