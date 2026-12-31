// The Trash: what was deleted, until the person restores it or deletes it for
// good. A Page goes there with everything inside it, a Project with its Pages,
// chats and Workspaces, a Property with its values. The other lists of Pages and
// Projects leave it out; Sessions and Workspaces stay in theirs, known by their
// Project, and a Property in its Database's setup (`deleted`).

import { z } from "zod";
import { liveListOutput } from "./live-list.ts";
import { property, propertyId } from "./database-setup.ts";
import { page, pageAuthor, pageId } from "./page.ts";
import { defineContract, procedure } from "./procedure.ts";
import { project } from "./project.ts";

const trashed = {
  /** The Page's, the Project's or the Property's own; many rows have one that is no Page's. */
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
  z.object({
    kind: z.literal("property"),
    ...trashed,
    property: property.pick({ name: true, type: true }),
    /** The Database it is one of, which may be in the Trash as well. */
    databaseId: pageId,
    /** How many rows hold something for it. */
    values: z.int().nonnegative(),
    /** None: its rows stay where they are. */
    pages: z.array(page).max(0),
  }),
  /** Many rows of one Database that were deleted, or taken away by an Undo, in one act: they come back together. */
  z.object({
    kind: z.literal("rows"),
    ...trashed,
    /** Theirs, which may be in the Trash as well. */
    databaseId: pageId,
    /** How many rows there are, without the Pages inside them. */
    rows: z.int().positive(),
    pages: z.array(page).min(1),
  }),
]);
export type TrashEntry = z.infer<typeof trashEntry>;

/** What a restore brought back. */
export const restored = z.object({
  /** The Page, where it is now, also when it only had to come back for its Property; null without one. */
  page: page.nullable(),
  /** The Project, also when it only had to come back for what was in it. */
  project: project.nullable(),
  /** The Property, by the name it has now, and the single changes that brought it back (`database.takeBack`). */
  property: z
    .object({
      id: propertyId,
      name: z.string(),
      databaseId: pageId,
      changes: z.array(z.int().positive()),
    })
    .nullable(),
  /** The rows that came back together, by their Database and how many they are. */
  rows: z.object({ databaseId: pageId, count: z.int().positive() }).nullable(),
});
export type Restored = z.infer<typeof restored>;

export const trashContract = defineContract({
  /** Everything in the Trash, kept live. */
  list: procedure({ permission: "read", callers: ["person"] }).output(liveListOutput(trashEntry)),
  /**
   * Puts something back: a Page in its old place, or directly in its Project
   * when that place is gone, a Property with its values. What it was in comes
   * back first when that was deleted too. A Status stays while its Database has
   * another one.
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
