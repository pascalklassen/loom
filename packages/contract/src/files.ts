// A checkout's files (the Files panel and editing): the tree of a Workspace's
// Worktree or of a Project's main checkout, one file's content, the lines that
// hold a text, where a linked file is today, and saving a draft into a Worktree.
// A path outside the checkout is refused with the code `outside-checkout`. And a file from the person's computer, uploaded from a
// browser for the agent to read.

import { z } from "zod";
import { gitCommit } from "./git.ts";
import { linkedFile, linkedLines, mostWordsOfLines } from "./link.ts";
import { defineContract, procedure } from "./procedure.ts";
import { projectId } from "./project.ts";
import { fileName, imageTypeOf } from "./prompt-image.ts";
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

export const fileNowInput = z.object({
  /** Whose copy is meant first: that of the Workspace the link's text belongs to, or the Project's own. */
  checkout: checkoutRef,
  path: linkedFile,
  lines: linkedLines.nullable(),
  /** What the lines said when they were linked; null where nobody noted it. */
  words: z.string().max(mostWordsOfLines).nullable(),
});
export type FileNowInput = z.infer<typeof fileNowInput>;

/** Where a file that was linked is today, or what became of it. */
export const fileNow = z.discriminatedUnion("state", [
  z.object({
    state: z.literal("there"),
    /** Whose copy has it: the one asked for, the Project's, or an open Workspace's that alone has it. */
    checkout: checkoutRef,
    /** Its path today. */
    path: linkedFile,
    /** The numbers its lines have today, or near where they were if they are `rewritten`. */
    lines: linkedLines.nullable(),
    rewritten: z.boolean(),
    /** What these lines say, where the link had no words for them. */
    words: z.string().nullable(),
  }),
  z.object({
    state: z.literal("deleted"),
    /** The last path it had. */
    path: linkedFile,
    /** Null when that isn't committed yet. */
    by: gitCommit.pick({ hash: true, subject: true, at: true }).nullable(),
  }),
  /** Neither the Project's code nor an open Workspace has it, nor did the Project's ever. */
  z.object({ state: z.literal("not-here") }),
  /** Git took too long over it, or couldn't say. */
  z.object({ state: z.literal("unknown") }),
]);
export type FileNow = z.infer<typeof fileNow>;

/** A search of the code stops after this many lines. */
export const maxFoundLines = 1000;

export const codeSearchInput = z.object({
  checkout: checkoutRef,
  /** Found as it is written: no patterns. */
  text: z.string().min(1).max(1000),
  /** Off, "fade" finds "Fade" too. */
  matchCapitals: z.boolean(),
  /** On, "fade" doesn't find "crossfade". */
  wholeWords: z.boolean(),
});
export type CodeSearchInput = z.infer<typeof codeSearchInput>;

export const foundLine = z.object({
  /** Its number in the file, from 1. */
  line: z.number().int().positive(),
  /**
   * The line without its indentation. Where a narrow list would hide the first
   * match, it starts shortly before that, with "…"; a long one is cut at its end.
   */
  text: z.string(),
  /** Where in `text` it matches: from `start` up to, not including, `end`. */
  matches: z.array(z.object({ start: z.number().int(), end: z.number().int() })),
});
export type FoundLine = z.infer<typeof foundLine>;

export const foundInCode = z.object({
  /** The files with a match, by path, each with its lines in order. */
  files: z.array(z.object({ path: z.string(), lines: z.array(foundLine) })),
  /** Whether the search stopped before it had seen everything: there may be more. */
  stopped: z.boolean(),
});
export type FoundInCode = z.infer<typeof foundInCode>;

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
   * Where a file that a Page or a message links to is today: a file that was moved is
   * followed, and lines are found again by what they said. It may take git a while
   * the first time.
   */
  now: procedure({ permission: "read", callers: ["person"] })
    .input(fileNowInput)
    .output(fileNow),
  /**
   * The lines that hold a text, in every file of the checkout git doesn't
   * ignore, tracked or not. Cancelling the call stops the search. A Workspace
   * refuses with the lifecycle's reason while it has no Worktree.
   */
  search: procedure({ permission: "read", callers: ["person"] })
    .input(codeSearchInput)
    .output(foundInCode),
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
 * The type of image a file's name says it is, which the server serves it as,
 * or null when an image tab doesn't show it: every image Loom knows, from the
 * one table an agent's images are read from too (`imageTypeOf`).
 */
export const shownImageTypeOf = imageTypeOf;

/** Whether a file's name says it is markdown, which opens rendered. */
export function isMarkdownPath(path: string): boolean {
  return /\.(md|markdown)$/i.test(path);
}

/** Where an image tab's bytes come from: a route of the server's own origin. */
export const imageRoute = "/files/image";

/**
 * The address of a checkout's image. `version` (the file's hash) makes a
 * changed file a new address.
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
