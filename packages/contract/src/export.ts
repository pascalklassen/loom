// Exports: Pages written out by hand, as one of two things. A Loom file has all that a Page
// is, for a Loom to import exactly as it was (docs/adr/0028-a-loom-file-holds-pages-as-they-are-kept.md,
// page-import.ts). Markdown files are to be read without Loom, which doesn't read them back.
//
// Loom makes one at a time. It goes into the folder the person picked, Markdown in a new
// folder of its own, or to a browser as one file (`exportFileUrl`).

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

/** What comes out: one file that Loom imports again, or Markdown files to read without it. */
export const exportAs = z.enum(["loom", "markdown"]);
export type ExportAs = z.infer<typeof exportAs>;

/** What the name of a Loom file ends with. */
export const loomFileEnding = ".loom";

/** The Pages that Markdown files are written for. A Template is none of them, but for one that is exported itself. */
export function pagesOfExport(of: ExportOf, pages: readonly Page[]): Page[] {
  if (of.kind === "everything") return outsideTemplates(pages);
  if (of.kind === "project") {
    return outsideTemplates(pages).filter(({ projectId: own }) => own === of.id);
  }
  const page = pages.find(({ id }) => id === of.id);
  return page ? [page, ...pagesUnder(pagesInReachOf(page, pages), page.id)] : [];
}

/** The Pages that go into a Loom file: with the Templates in them, which belong to what is exported. */
export function pagesOfLoomFile(of: ExportOf, pages: readonly Page[]): Page[] {
  if (of.kind === "everything") return [...pages];
  if (of.kind === "project") return pages.filter(({ projectId: own }) => own === of.id);
  const page = pages.find(({ id }) => id === of.id);
  return page ? [page, ...pagesUnder(pages, page.id)] : [];
}

export const exportStatus = z.object({
  id: z.uuid(),
  of: exportOf,
  as: exportAs,
  /** What the folder is called, or the file without its ending. */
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
  /** The titles of the Pages whose text Loom couldn't read: all the rest of them is there. */
  unread: z.array(z.string()),
  /** Once it is done, the folder or the Loom file that was made. */
  folder: z.string().nullable(),
  /** In a sentence, why it failed. */
  why: z.string().nullable(),
  /**
   * The folder or file with a part of it, when that couldn't be removed again. Not `seen`, it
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
   * Starts one. With `folder` a new folder or file is made in there, which `status`
   * follows. When one by its name is there already nothing begins, unless `anyName`
   * lets it take the next name that is free. Without `folder` it waits for the
   * browser to fetch the file. CONFLICT while another one is under way.
   */
  start: procedure({ permission: "admin", callers: ["person"] })
    .input(
      z.object({
        of: exportOf,
        as: exportAs,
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

/** Where a browser fetches an export's file, once: the server's own origin. */
export const exportRoute = "/exports";
export const exportFileUrl = (id: string): string => `${exportRoute}/${id}`;
