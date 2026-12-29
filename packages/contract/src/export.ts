// Exports: Pages written out as Markdown files, to be read without Loom. By hand
// only, and Loom doesn't read them back; what brings Loom back is a backup.
//
// Loom makes one at a time. It goes into a new folder in the one the person picked,
// or to a browser as one zip file (`exportFileUrl`).

import { z } from "zod";
import { liveOutput } from "./live.ts";
import { outsideTemplates, pagesInReachOf, pagesUnder } from "./page-tree.ts";
import { pageId, type Page } from "./page.ts";
import { defineContract, procedure } from "./procedure.ts";
import { projectId } from "./project.ts";

/** What is written out: a Page or a Project with all the Pages in it, or every Page. */
export const exportOf = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("page"), id: pageId }),
  z.object({ kind: z.literal("project"), id: projectId }),
  z.object({ kind: z.literal("everything") }),
]);
export type ExportOf = z.infer<typeof exportOf>;

/** The Pages that an export writes out. A Template is none of them, but for one that is exported itself. */
export function pagesOfExport(of: ExportOf, pages: readonly Page[]): Page[] {
  if (of.kind === "everything") return outsideTemplates(pages);
  if (of.kind === "project") {
    return outsideTemplates(pages).filter(({ projectId: own }) => own === of.id);
  }
  const page = pages.find(({ id }) => id === of.id);
  return page ? [page, ...pagesUnder(pagesInReachOf(page, pages), page.id)] : [];
}

export const exportStatus = z.object({
  id: z.uuid(),
  of: exportOf,
  /** What the folder is called, or the zip file and the folder in it. */
  name: z.string().min(1),
  /** The folder the new one goes into, as an absolute path on the server; null for a zip file. */
  into: z.string().nullable(),
  /**
   * `failed` with a `why`; `stopped` by the person. Neither leaves anything of a
   * folder, but for what `left` names.
   */
  state: z.enum(["running", "done", "stopped", "failed"]),
  /** How many Pages are written, of how many. */
  pages: z.object({ done: z.int().nonnegative(), all: z.int().positive() }),
  /** How much is written, in bytes. */
  size: z.int().nonnegative(),
  /** How many pictures and files Loom doesn't have, so that only their names are there. */
  missing: z.int().nonnegative(),
  /** The titles of the Pages whose text Loom couldn't read: their files say so, and have all the rest. */
  unread: z.array(z.string()),
  /** Once it is done, the folder that was made. */
  folder: z.string().nullable(),
  /** In a sentence, why it failed. */
  why: z.string().nullable(),
  /**
   * The folder with a part of it, when that couldn't be removed again. Not `seen`, it
   * couldn't be reached any more, a drive that was pulled out say: it may be there or not.
   */
  left: z.object({ folder: z.string(), seen: z.boolean() }).nullable(),
});
export type ExportStatus = z.infer<typeof exportStatus>;

export const exportStarted = z.discriminatedUnion("began", [
  z.object({ began: z.literal(true), status: exportStatus }),
  /** `folder` is there already and stays as it is; `free` is a name nothing has yet. */
  z.object({ began: z.literal(false), folder: z.string(), free: z.string() }),
]);
export type ExportStarted = z.infer<typeof exportStarted>;

export const exportContract = defineContract({
  /** The export under way, or the last one since Loom started, kept live: every event is all of it. */
  status: procedure({ permission: "read", callers: ["person"] }).output(
    liveOutput(exportStatus.nullable(), exportStatus.nullable()),
  ),
  /**
   * Starts one. With `folder` it goes into a new folder in there, which `status`
   * follows. When one by its name is there already nothing begins, unless `anyName`
   * lets it take the next name that is free. Without `folder` it waits for the
   * browser to fetch the file. CONFLICT while another one is under way.
   */
  start: procedure({ permission: "admin", callers: ["person"] })
    .input(
      z.object({
        of: exportOf,
        folder: z.string().trim().min(1).optional(),
        anyName: z.literal(true).optional(),
      }),
    )
    .output(exportStarted),
  /** Stops it. Nothing happens when it is over already. */
  stop: procedure({ permission: "admin", callers: ["person"] })
    .input(z.object({ id: z.uuid() }))
    .output(exportStatus.nullable()),
});

/** Where a browser fetches an export's zip file, once: the server's own origin. */
export const exportRoute = "/exports";
export const exportFileUrl = (id: string): string => `${exportRoute}/${id}`;
