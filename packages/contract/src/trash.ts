// The Trash: what was deleted, until the person restores it or deletes it for
// good. A Page goes there with everything inside it, a Project with its Pages,
// chats and Workspaces. The other lists of Pages and Projects leave it out;
// Sessions and Workspaces stay in theirs, known by their Project.

import { z } from "zod";
import { liveListOutput } from "./live-list.ts";
import { page, pageAuthor } from "./page.ts";
import { defineContract, procedure } from "./procedure.ts";
import { project } from "./project.ts";

const trashed = {
  /** The Page's or the Project's own. */
  id: z.string().min(1),
  /** When it was deleted, in milliseconds since the epoch. */
  at: z.int().nonnegative(),
  by: pageAuthor,
};

/** One thing the person, a Session or Loom deleted, with what went along. */
export const trashEntry = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("page"),
    ...trashed,
    /** The Page itself, then everything that was inside it. */
    pages: z.array(page).min(1),
  }),
  z.object({
    kind: z.literal("project"),
    ...trashed,
    project,
    /** Its Pages, but for those that were deleted before it: they have an entry of their own. */
    pages: z.array(page),
  }),
]);
export type TrashEntry = z.infer<typeof trashEntry>;

/** What a restore brought back. */
export const restored = z.object({
  /** The Page, where it is now; null when it was a Project's restore. */
  page: page.nullable(),
  /** The Project, also when it only had to come back for its Page. */
  project: project.nullable(),
});
export type Restored = z.infer<typeof restored>;

export const trashContract = defineContract({
  /** Everything in the Trash, kept live. */
  list: procedure({ permission: "read", callers: ["person"] }).output(liveListOutput(trashEntry)),
  /**
   * Puts something back: a Page in its old place, or directly in its Project
   * when that place is gone. A Project that was deleted too comes back first.
   */
  restore: procedure({ permission: "operate", callers: ["person"] })
    .input(z.object({ id: trashed.id }))
    .output(restored),
  /**
   * Deletes for good, with all history: a Project takes its chats and
   * Workspaces along, and the Pages that were deleted from it before. What
   * isn't in the Trash any more is passed over.
   */
  deleteForGood: procedure({ permission: "admin", callers: ["person"] })
    .input(z.object({ ids: z.array(trashed.id).min(1) }))
    .output(z.object({ ids: z.array(trashed.id) })),
});
