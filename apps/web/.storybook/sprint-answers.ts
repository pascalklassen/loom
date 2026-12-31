// What the server does for "Add sprints", as far as a story shows it.

import { addDays, layoutSet, newView, sprintDays } from "@loom/databases";
import type { QueryClient } from "@tanstack/react-query";
import { databaseQuery } from "../src/databases/database-query.ts";
import { rowAt } from "../src/databases/database-samples.ts";
import { days, seedSprints, sprint, sprintsPage } from "../src/databases/sprint-samples.ts";

/** A Database with the first two sprints, which the Tasks can be put in, and a View of the current one. */
export function addSprints(client: QueryClient, input: unknown) {
  const { databaseId, weeks, from } = input as { databaseId: string; weeks: number; from: string };
  const sprints = [from, addDays(from, weeks * 7)].map((begins, index) => {
    const span = sprintDays(begins, weeks);
    const values = { [days.id]: `${span.from}/${span.to}` };
    return rowAt(9601 + index, `Sprint ${index + 1}`, values, sprintsPage);
  });
  seedSprints(client, sprints);
  const { setup, rows } = client.getQueryData(databaseQuery(databaseId).queryKey)!;
  const asked = {
    name: "Current sprint",
    shown: setup.properties.map(({ id }) => id),
    ...layoutSet(setup, "board"),
    filters: [{ property: sprint.id, test: "current-sprint" as const }],
  };
  const view = newView(asked, setup.views.length, crypto.randomUUID());
  client.setQueryData(databaseQuery(databaseId).queryKey, {
    rows,
    setup: {
      ...setup,
      properties: [...setup.properties, sprint],
      views: [...setup.views, view],
    },
  });
  return { changes: [31], sprints: sprintsPage, view: view.id };
}
