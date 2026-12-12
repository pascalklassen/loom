// A checkout's files (plan phase 8, the Files panel and editing): the tree of
// a Workspace's Worktree or of a Project's main checkout, one file's content,
// and saving a draft into a Worktree. A path outside the checkout is refused
// with the code `outside-checkout` (docs/decisions/workspaces.md). And a file
// from the person's computer, uploaded from a browser for the agent to read.

import { z } from "zod";
import { defineContract, procedure } from "./procedure.ts";
import { projectId } from "./project.ts";
import { fileName } from "./prompt-image.ts";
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

/** A file from the person's computer larger than this isn't uploaded. */
export const maxUploadBytes = 10 * 1024 * 1024;

export const fileUploadInput = z.object({
  /** The file's name on the person's computer. */
  name: fileName,
  /** Its bytes, in base64. */
  data: z.base64().max(Math.ceil(maxUploadBytes / 3) * 4),
});

export const fileUploaded = z.object({
  /** Where the server keeps it: an absolute path the agent can read. */
  path: z.string(),
});
export type FileUploaded = z.infer<typeof fileUploaded>;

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
  /**
   * Keeps a file a browser uploads from the person's computer (dropped on the
   * composer), so the agent can read it by its path: a folder of its own in
   * Loom's data folder, under its own name. A name with folders in it is
   * BAD_REQUEST.
   */
  upload: procedure({ permission: "operate", callers: ["person"] })
    .input(fileUploadInput)
    .output(fileUploaded),
});

/**
 * The images an image tab shows, by their name's extension, with the type the
 * server serves them as.
 */
const shownImageTypes: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  bmp: "image/bmp",
  ico: "image/x-icon",
  svg: "image/svg+xml",
};

/** The type of image a file's name says it is, or null when an image tab doesn't show it. */
export function shownImageTypeOf(path: string): string | null {
  const dot = path.lastIndexOf(".");
  if (dot === -1 || dot < path.lastIndexOf("/")) return null;
  return shownImageTypes[path.slice(dot + 1).toLowerCase()] ?? null;
}

/** Whether a file's name says it is markdown, which opens rendered. */
export function isMarkdownPath(path: string): boolean {
  return /\.(md|markdown)$/i.test(path);
}

/** Where an image tab's bytes come from: a route of the server's own origin. */
export const imageRoute = "/files/image";

/**
 * The address of a checkout's image (docs/decisions/loopback-security.md, CSP
 * widenings). `version` (the file's hash) makes a changed file a new address.
 */
export function imageUrl(checkout: CheckoutRef, path: string, version?: string | null): string {
  const query = new URLSearchParams(
    "workspaceId" in checkout
      ? { workspaceId: checkout.workspaceId }
      : { projectId: checkout.projectId },
  );
  query.set("path", path);
  if (version) query.set("v", version);
  return `${imageRoute}?${query.toString()}`;
}
