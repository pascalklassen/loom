// Daily notes: one Database holds a row for each day, with the day in one of its Dates.
// The first time the person says which Project keeps it. A day has at most one, however
// it comes to be: the server refuses a second one, by whoever.

import { z } from "zod";
import { liveOutput } from "./live.ts";
import { page, pageId } from "./page.ts";
import { defineContract, procedure } from "./procedure.ts";
import { projectId } from "./project.ts";

export const dailyNotes = z.object({
  /**
   * The Database that keeps them, which may be in the Trash. Null until the person has
   * picked its Project or one was made from Loom's own Template, again once it is deleted
   * for good, and while it is in a Template or a Workspace.
   */
  databaseId: pageId.nullable(),
  /** Today's, as soon as there is one. Today is the day where Loom runs (`system.today`). */
  todaysId: pageId.nullable(),
});
export type DailyNotes = z.infer<typeof dailyNotes>;

export const dailyNotesContract = defineContract({
  /** Where they are and which is today's, kept live. */
  get: procedure({ permission: "read", callers: ["person"] }).output(
    liveOutput(dailyNotes, dailyNotes),
  ),
  /**
   * Makes the Database for them in a Project, and answers with it. One that is there
   * already stays, in whatever Project; one in the Trash no longer keeps them.
   */
  keepIn: procedure({ permission: "operate", callers: ["person"] })
    .input(z.object({ projectId }))
    .output(page),
  /** Today's note, made if there is none yet. Null without a Database for it that is there. */
  openToday: procedure({ permission: "operate", callers: ["person"] }).output(page.nullable()),
});
