// Imports of a Loom file: the Pages in it come back as they were exported, as new ones with
// ids of their own (docs/adr/0028-a-loom-file-holds-pages-as-they-are-kept.md). What writes
// such a file is an export (export.ts). Rows out of a CSV file are csv-import.ts.
//
// The file is sent whole to `importRoute`, which answers with an `arrivedFile`. Nothing is
// made of it before `run`.

import { z } from "zod";
import { pageId, pagePlace } from "./page.ts";
import { defineContract, procedure } from "./procedure.ts";
import { projectId } from "./project.ts";

/** A Loom file that arrived and can be imported. */
export const arrivedFile = z.object({
  id: z.uuid(),
  /** What was exported: the title of its first Page, or the name of its Project. */
  name: z.string(),
  /** Milliseconds since the epoch. */
  madeAt: z.int().nonnegative(),
  /** How many Pages are in it, Templates among them. */
  pages: z.int().positive(),
  /** The names of the Projects they were in. */
  projects: z.array(z.string()).min(1),
  /** Whether one of those has instructions, which Claude goes by in the Project that is made. */
  instructed: z.boolean(),
  /** How many pictures and files the Loom it is from didn't have any more. */
  missing: z.int().nonnegative(),
  /**
   * The titles of the Pages that those in it link to or show, and that are neither in it nor
   * here: what leads to them leads nowhere.
   */
  elsewhere: z.array(z.string()),
});
export type ArrivedFile = z.infer<typeof arrivedFile>;

/** Where the Pages go: on top of what is in a place, or into new Projects like those they were in. */
export const pagesInto = z.union([
  z.object({ place: pagePlace }),
  z.object({ projects: z.literal("new") }),
]);
export type PagesInto = z.infer<typeof pagesInto>;

export const pagesImported = z.object({
  /** Those that were on top in the file, in their order. */
  pages: z.array(pageId),
  /** The Projects that were made. */
  projects: z.array(projectId),
  /** The single changes that made the Pages (`database.takeBack`). */
  changes: z.array(z.int().positive()),
  /** The names of the Properties whose values have no place there, as with a move of a row. */
  left: z.array(z.string()),
});
export type PagesImported = z.infer<typeof pagesImported>;

export const pageImportContract = defineContract({
  /**
   * Makes the Pages, all of them or none. NOT_FOUND once the file is gone: Loom lets go of
   * one after an hour, and when it starts anew.
   */
  run: procedure({ permission: "admin", callers: ["person"] })
    .input(z.object({ id: z.uuid(), into: pagesInto }))
    .output(pagesImported),
  /** Lets go of a file that isn't to be imported after all. */
  letGo: procedure({ permission: "operate", callers: ["person"] }).input(
    z.object({ id: z.uuid() }),
  ),
});

/** Where a Loom file goes, by POST with nothing else in the body: the server's own origin. */
export const importRoute = "/imports";
