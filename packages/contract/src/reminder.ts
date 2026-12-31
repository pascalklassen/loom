// What Loom reminds of: rows whose day is near, as their Date's `remind` says. One is there
// until the person has seen it, in any window.

import { z } from "zod";
import { day, propertyId } from "./database-setup.ts";
import { clockTime } from "./date-value.ts";
import { liveListOutput } from "./live-list.ts";
import { page } from "./page.ts";
import { defineContract, procedure } from "./procedure.ts";

const pageId = page.shape.id;

/** The rows that one Date of a Database's reminds of, all for the same day. */
export const reminded = z.object({
  /** The Date's id and the day, and so the same for one more row. */
  id: z.string().min(1),
  database: z.object({ id: pageId, title: z.string() }),
  propertyId,
  day,
  /** Each with its time on that day if it has one: whole days first, then by the time; one at least. */
  rows: z.array(z.object({ id: pageId, title: z.string(), at: clockTime.optional() })).min(1),
});
export type Reminded = z.infer<typeof reminded>;

export const reminderContract = defineContract({
  /** Those nobody has seen yet, kept live. */
  open: procedure({ permission: "read", callers: ["person"] }).output(liveListOutput(reminded)),
  /** The person has seen one: it goes from every window. */
  seen: procedure({ permission: "operate", callers: ["person"] })
    .input(z.object({ id: reminded.shape.id }))
    .output(z.object({ id: reminded.shape.id })),
});
