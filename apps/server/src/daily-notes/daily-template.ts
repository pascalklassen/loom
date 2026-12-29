// What the Database for daily notes starts with, and what a day's note does. The only
// place that says so: Loom's own Template for them goes here, and a Template the person
// marked for every new row is asked for in `newNote`.

import { randomUUID } from "node:crypto";
import type { Day } from "@loom/contract";
import { longDay, newSetup } from "@loom/databases";

/** A Date, and a table with the newest first. */
export function newDailyNotes() {
  const { properties, views } = newSetup([{ name: "Day", type: "date" }], randomUUID);
  const dayProperty = properties[0]!.id;
  const newestFirst = {
    ...views[0]!,
    name: "Newest first",
    sorts: [{ property: dayProperty, down: true }],
  };
  return {
    page: { title: "Daily notes", icon: "🌤️", setup: { properties, views: [newestFirst] } },
    dayProperty,
  };
}

/** An empty Page named after its day. */
export const newNote = (day: Day, dayProperty: string) => ({
  title: longDay(day),
  values: { [dayProperty]: day },
});
