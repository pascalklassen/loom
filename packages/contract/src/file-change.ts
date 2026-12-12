// What a Worktree's watcher saw (plan step 8.7): files created, changed or
// deleted on disk, by whoever wrote them, sent through `workspace.subscribe`.

import { z } from "zod";

export const fileChangeKind = z.enum(["created", "changed", "deleted"]);
export type FileChangeKind = z.infer<typeof fileChangeKind>;

export const fileChange = z.object({
  kind: fileChangeKind,
  /**
   * Relative to the checkout, with `/` between folders, as `files.tree` lists
   * it. A deleted path may be a folder: everything under it went with it.
   * Files git ignores are never sent.
   */
  path: z.string().min(1),
});
export type FileChange = z.infer<typeof fileChange>;
