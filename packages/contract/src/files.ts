// A checkout's files (plan phase 8, the Files panel and editing): the tree of
// a Workspace's Worktree or of a Project's main checkout, one file's content,
// and saving a draft into a Worktree. A path outside the checkout is refused
// with the code `outside-checkout` (docs/decisions/workspaces.md).

import { z } from "zod";
import { defineContract, procedure } from "./procedure.ts";
import { projectId } from "./project.ts";
import { workspaceId } from "./workspace.ts";

/**
 * Whose files: a Workspace's Worktree, or a Project's main checkout, which
 * opens read-only.
 */
export const checkoutRef = z.union([z.object({ workspaceId }), z.object({ projectId })]);
export type CheckoutRef = z.infer<typeof checkoutRef>;

export const filesTreeInput = z.object({ checkout: checkoutRef });

/**
 * Every file of the checkout git doesn't ignore, tracked or not, by its path
 * relative to the checkout with `/` between folders. Folders are implied.
 */
export const fileTree = z.object({ paths: z.array(z.string()) });
export type FileTree = z.infer<typeof fileTree>;

export const fileReadInput = z.object({ checkout: checkoutRef, path: z.string().min(1) });

/** Files larger than this are read as too large, not sent. */
export const maxReadBytes = 2 * 1024 * 1024;

export const fileContent = z.object({
  path: z.string(),
  /** The text, or null when it isn't shown. */
  content: z.string().nullable(),
  /**
   * Why the content isn't shown: binary, larger than `maxReadBytes`, or
   * deleted: there is no file at the path (anymore), as when a watcher saw it
   * go while its tab was open.
   */
  unshown: z.enum(["binary", "too-large", "deleted"]).nullable(),
  /** The SHA-256 of the file's bytes, in hex: what a draft started from. Null when deleted. */
  hash: z.string().nullable(),
});
export type FileContent = z.infer<typeof fileContent>;

export const fileSaveInput = z.object({
  checkout: checkoutRef,
  path: z.string().min(1),
  /** The draft's text, written as it is. */
  content: z.string(),
  /**
   * The hash of the file the draft started from (`fileContent.hash`), or null
   * when it started from no file there. The save is refused when the file on
   * disk isn't that one now.
   */
  base: z.string().nullable(),
});

export const fileSaved = z.object({
  /** The SHA-256 of the bytes written, in hex: the base of the next draft. */
  hash: z.string(),
});
export type FileSaved = z.infer<typeof fileSaved>;

export const filesContract = defineContract({
  /** The checkout's files. A Workspace refuses with the lifecycle's reason while it has no Worktree. */
  tree: procedure({ permission: "read", callers: ["person", "agent"] })
    .input(filesTreeInput)
    .output(fileTree),
  /**
   * One file. A path with no file is answered as deleted, a folder is NOT_FOUND,
   * and a path that leaves the checkout is refused with `outside-checkout`.
   */
  read: procedure({ permission: "read", callers: ["person", "agent"] })
    .input(fileReadInput)
    .output(fileContent),
  /**
   * Writes a draft into a Workspace's Worktree; a Workspace action, allowed
   * while it is open. Refused with `changed-on-disk` when the file isn't the
   * one the draft started from, with `main-checkout` for a Project's main
   * checkout, and with `outside-checkout` for a path that leaves the checkout.
   */
  save: procedure({ permission: "operate", callers: ["person"] })
    .input(fileSaveInput)
    .output(fileSaved),
});
