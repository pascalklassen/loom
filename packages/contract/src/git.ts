// The person's own git in a Workspace (plan step 8.9, docs/decisions/landing.md):
// its Worktree's status, a file's staged or unstaged diff, and staging or
// unstaging a file, one hunk of it (plan step 8.10) or everything; committing what is staged, with a message
// the person may have drafted by a model, and the branch's recent commits
// (plan step 8.11). Reads are allowed while the Workspace's files can be read
// (the `changes` action); changing the index is the `stage` action and
// committing the `commit` action, both for an open Workspace only. A path
// outside the Worktree is refused with `outside-checkout`. Comparing the
// branch with its base is `workspace.changes` and `workspace.fileDiff`.

import { z } from "zod";
import { gitStatus } from "./git-status.ts";
import { defineContract, procedure } from "./procedure.ts";
import { fileDiff, workspaceId, workspaceRef } from "./workspace.ts";

/** Which change of a file: the index against HEAD, or the Worktree against the index. */
export const diffSide = z.enum(["staged", "unstaged"]);
export type DiffSide = z.infer<typeof diffSide>;

export const gitPathInput = z.object({ workspaceId, path: z.string().min(1) });

/**
 * A file's diff from `git.diff`, with a digest of both sides as they were
 * read, which staging one of its hunks names.
 */
export const gitFileDiff = fileDiff.extend({ hash: z.string() });
export type GitFileDiff = z.infer<typeof gitFileDiff>;

/**
 * Lines `start` up to, not including, `end`, counted from 1. When they are
 * equal the span is empty and names the place before line `start`.
 */
export const lineSpan = z
  .object({ start: z.int().min(1), end: z.int().min(1) })
  .refine((span) => span.end >= span.start, { message: "A span ends before it starts" });
export type LineSpan = z.infer<typeof lineSpan>;

/**
 * One change of a diff, as the diff editor finds it: the original side's lines
 * that became the modified side's. One of the two may be empty: lines added,
 * or lines removed.
 */
export const diffHunk = z
  .object({ original: lineSpan, modified: lineSpan })
  .refine(
    ({ original, modified }) => original.end > original.start || modified.end > modified.start,
    { message: "A hunk changes some lines" },
  );
export type DiffHunk = z.infer<typeof diffHunk>;

export const hunkInput = z.object({
  workspaceId,
  path: z.string().min(1),
  hunk: diffHunk,
  /** The `hash` of the diff the hunk was found in: its unstaged diff to stage, its staged one to unstage. */
  diffHash: z.string().min(1),
});

export const gitDiffInput = z.object({ workspaceId, path: z.string().min(1), side: diffSide });

/** A commit message: what `git commit` records, its first line the subject. */
export const commitMessage = z.string().trim().min(1).max(20_000);

export const commitInput = z.object({ workspaceId, message: commitMessage });

/** One commit of the Workspace's history. */
export const gitCommit = z.object({
  hash: z.string(),
  /** The first line of its message. */
  subject: z.string(),
  author: z.string(),
  /** When it was committed, in ms since the epoch. */
  at: z.int().nonnegative(),
  /**
   * Made on the workspace branch, by the person or the agent, since it forked
   * from its base; false for the base branch's own commits before that.
   */
  onBranch: z.boolean(),
});
export type GitCommit = z.infer<typeof gitCommit>;

export const recentCommitsInput = z.object({
  workspaceId,
  /** How many, newest first; 20 when absent. */
  limit: z.int().min(1).max(200).optional(),
});

export const commitResult = z.object({
  commit: gitCommit,
  /** The Worktree's status after the commit, which followers get too. */
  status: gitStatus,
});
export type CommitResult = z.infer<typeof commitResult>;

export const draftedMessage = z.object({ message: z.string() });

export const gitContract = defineContract({
  /** The Worktree's status, with line counts. */
  status: procedure({ permission: "read", callers: ["person", "agent"] })
    .input(workspaceRef)
    .output(gitStatus),
  /**
   * One file's staged change (HEAD to the index) or unstaged change (the index
   * to the Worktree). A side without a change answers the same text on both
   * sides; a conflicted file's unstaged change starts from the Workspace's side.
   */
  diff: procedure({ permission: "read", callers: ["person", "agent"] })
    .input(gitDiffInput)
    .output(gitFileDiff),
  /** Stages a file as it is in the Worktree, deleted or not; a conflicted file becomes resolved. */
  stage: procedure({ permission: "operate", callers: ["person"] })
    .input(gitPathInput)
    .output(gitStatus),
  /** Takes a file out of the index back to HEAD, its Worktree copy untouched. */
  unstage: procedure({ permission: "operate", callers: ["person"] })
    .input(gitPathInput)
    .output(gitStatus),
  /**
   * Stages one hunk of the file's unstaged diff: the index takes exactly those
   * lines from the Worktree. Refused with `stale-hunk` when the index or the
   * file changed since that diff was read.
   */
  stageHunk: procedure({ permission: "operate", callers: ["person"] })
    .input(hunkInput)
    .output(gitStatus),
  /**
   * Unstages one hunk of the file's staged diff: the index takes those lines
   * back from HEAD, the Worktree untouched. Refused with `stale-hunk` when the
   * index or HEAD changed since that diff was read.
   */
  unstageHunk: procedure({ permission: "operate", callers: ["person"] })
    .input(hunkInput)
    .output(gitStatus),
  /** Stages every change in the Worktree, untracked files too. */
  stageAll: procedure({ permission: "operate", callers: ["person"] })
    .input(workspaceRef)
    .output(gitStatus),
  /** Unstages everything. */
  unstageAll: procedure({ permission: "operate", callers: ["person"] })
    .input(workspaceRef)
    .output(gitStatus),
  /**
   * Commits what is staged onto the workspace branch with the person's git
   * identity. Refused with `nothing-staged`, or `unresolved-conflicts` while a
   * merge left files unresolved.
   */
  commit: procedure({ permission: "operate", callers: ["person"] })
    .input(commitInput)
    .output(commitResult),
  /** The commits HEAD reaches, newest first: the branch's own, then its base's before it forked. */
  recentCommits: procedure({ permission: "read", callers: ["person", "agent"] })
    .input(recentCommitsInput)
    .output(z.array(gitCommit)),
  /**
   * A commit message for what is staged, written by one model call on the
   * staged diff that never touches a Session. Refused with `nothing-staged`.
   */
  draftMessage: procedure({ permission: "operate", callers: ["person"] })
    .input(workspaceRef)
    .output(draftedMessage),
});
