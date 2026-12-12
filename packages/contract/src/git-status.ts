// A Worktree's git status (plan step 8.9): what is staged, what isn't, and
// what is in conflict, each file with its added and removed lines. Sent by
// `git.status` and, as it changes, through `workspace.subscribe`.

import { z } from "zod";

export const gitFileStatus = z.enum([
  "modified",
  "added",
  "deleted",
  "renamed",
  /** New to git: in the unstaged list only. */
  "untracked",
  /** Unmerged: in the conflicted list only. */
  "conflicted",
]);
export type GitFileStatus = z.infer<typeof gitFileStatus>;

export const gitFile = z.object({
  /** Relative to the Worktree, with `/` between folders. */
  path: z.string(),
  /** A renamed file's earlier path. */
  oldPath: z.string().optional(),
  status: gitFileStatus,
  additions: z.int().nonnegative(),
  deletions: z.int().nonnegative(),
  binary: z.boolean(),
});
export type GitFile = z.infer<typeof gitFile>;

/** Each list is sorted by path. A file may be both staged and unstaged, never also conflicted. */
export const gitStatus = z.object({
  /** The index against HEAD: what the next commit takes. */
  staged: z.array(gitFile),
  /** The Worktree against the index, untracked files included. */
  unstaged: z.array(gitFile),
  /** Files a merge left unresolved; staging one marks it resolved. */
  conflicted: z.array(gitFile),
});
export type GitStatus = z.infer<typeof gitStatus>;
