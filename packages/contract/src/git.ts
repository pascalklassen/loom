// The person's own git in a Workspace (plan step 8.9, docs/decisions/landing.md):
// its Worktree's status, a file's staged or unstaged diff, and staging or
// unstaging a file or everything. Reads are allowed while the Workspace's files
// can be read (the `changes` action); changing the index is the `stage` action,
// for an open Workspace only. A path outside the Worktree is refused with
// `outside-checkout`.

import { z } from "zod";
import { gitStatus } from "./git-status.ts";
import { defineContract, procedure } from "./procedure.ts";
import { fileDiff, workspaceId, workspaceRef } from "./workspace.ts";

/** Which change of a file: the index against HEAD, or the Worktree against the index. */
export const diffSide = z.enum(["staged", "unstaged"]);
export type DiffSide = z.infer<typeof diffSide>;

export const gitPathInput = z.object({ workspaceId, path: z.string().min(1) });

export const gitDiffInput = z.object({ workspaceId, path: z.string().min(1), side: diffSide });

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
    .output(fileDiff),
  /** Stages a file as it is in the Worktree, deleted or not; a conflicted file becomes resolved. */
  stage: procedure({ permission: "operate", callers: ["person"] })
    .input(gitPathInput)
    .output(gitStatus),
  /** Takes a file out of the index back to HEAD, its Worktree copy untouched. */
  unstage: procedure({ permission: "operate", callers: ["person"] })
    .input(gitPathInput)
    .output(gitStatus),
  /** Stages every change in the Worktree, untracked files too. */
  stageAll: procedure({ permission: "operate", callers: ["person"] })
    .input(workspaceRef)
    .output(gitStatus),
  /** Unstages everything. */
  unstageAll: procedure({ permission: "operate", callers: ["person"] })
    .input(workspaceRef)
    .output(gitStatus),
});
