// Two Databases for the stories in which Formulas follow links: Specs, and the Tasks
// that say which Spec they are for.

import type { Page, RowValues } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { samplePage } from "../pages/page-samples.ts";
import {
  idOf,
  optionIn,
  options,
  property,
  rowAt,
  seedDatabase,
  seedListed,
  setupOf,
  type SampleRow,
  type SampleView,
} from "./database-samples.ts";

export const specsPage = samplePage(idOf("ba", 9200), "Specs", 60, { database: true });
export const tasksPage = samplePage(idOf("ba", 9300), "Tasks", 70, { database: true });

const state = property(
  31,
  "State",
  "status",
  options(31, [
    ["To do", "todo"],
    ["Under way", "doing"],
    ["Done", "done"],
  ]),
);
/** Which Spec a Task is for. */
const spec = property(32, "Spec", "pages", { linksTo: specsPage.id });
export const ofTasks = {
  state,
  spec,
  hours: property(33, "Hours", "number"),
  /** Another way from a Task to a Spec. */
  touches: property(34, "Touches", "pages", { linksTo: specsPage.id }),
};

const done = `{value:${state.id}:${optionIn(state, "Done").id}}`;
export const ofSpecs = {
  finished: property(41, "Finished", "formula", {
    look: "percent",
    formula: `COUNTIF({linked:${spec.id}}.{property:${state.id}},${done})/COUNTA({linked:${spec.id}})`,
  }),
  hours: property(42, "Hours", "formula", {
    formula: `SUM({linked:${spec.id}}.{property:${ofTasks.hours.id}})`,
  }),
  notes: property(43, "Read first", "pages"),
};

const at = (number: number, title: string, values: RowValues = {}) =>
  rowAt(number, title, values, specsPage);
export const fourSpecs: SampleRow[] = [
  at(9201, "Search in every Page"),
  at(9202, "Dark reading"),
  at(9203, "Print a Page"),
  // Nobody has started on it.
  at(9204, "Two windows"),
];
type Task = [title: string, spec: number, state: string, hours: number];
const tasks: Task[] = [
  ["Read the words of a Page", 0, "Done", 6],
  ["Rank what is found", 0, "Done", 4],
  ["Show where it was found", 0, "Under way", 3],
  ["Search while typing", 0, "To do", 2],
  ["Pick the colours", 1, "Done", 2],
  ["Check the contrast", 1, "Done", 1],
  ["Break between blocks", 2, "To do", 8],
];
export const sevenTasks: SampleRow[] = tasks.map(([title, of, now, hours], index) =>
  rowAt(
    9301 + index,
    title,
    {
      [spec.id]: [fourSpecs[of]!.page.id],
      [state.id]: optionIn(state, now).id,
      [ofTasks.hours.id]: hours,
    },
    tasksPage,
  ),
);

/** Tasks for the first Spec, as many as somebody has after years. */
export const manyTasks = (count: number): SampleRow[] =>
  Array.from({ length: count }, (_, index) =>
    rowAt(
      20_000 + index,
      `Task ${index + 1}`,
      { [spec.id]: [fourSpecs[0]!.page.id], [ofTasks.hours.id]: 1 },
      tasksPage,
    ),
  );

/** What the server has told of the Tasks: their setup and rows, or only the setup. */
export const seedTasks = (
  queryClient: QueryClient,
  rows: readonly SampleRow[] | null,
  properties = [state, spec, ofTasks.hours],
) => {
  const setup = setupOf(properties);
  if (rows) seedDatabase(queryClient, tasksPage.id, setup, rows);
  seedListed(queryClient, tasksPage, setup);
};
export const seedSpecs = (
  queryClient: QueryClient,
  properties = Object.values(ofSpecs),
  views?: readonly SampleView[],
) => {
  seedDatabase(queryClient, specsPage.id, setupOf(properties, views), fourSpecs);
};
/** Every Page of the two. */
export const linkedPages = (rows: readonly SampleRow[] = sevenTasks): Page[] => [
  specsPage,
  tasksPage,
  ...[...fourSpecs, ...rows].map(({ page }) => page),
];
