// Tasks (plan step 5.3, docs/decisions/tasks.md): one change in one Project,
// made in its own Worktree by one Session.

import { z } from "zod";
import { permissionMode } from "./agent.ts";
import { liveListOutput } from "./live-list.ts";
import { liveOutput } from "./live.ts";
import { defineContract, procedure } from "./procedure.ts";
import { projectId } from "./project.ts";
import { sessionId } from "./session.ts";

export const taskId = z.uuid();

export const taskState = z.enum([
  /** The Worktree is being made. */
  "creating",
  /** The Project's setup command runs. */
  "setting-up",
  /** Setup exited non-zero or was cut off: retry it, or start anyway. */
  "setup-failed",
  /** The Session exists; its own state says how the agent is doing. */
  "open",
  /** The Worktree is being removed; a failed removal stays here, with the error. */
  "closing",
  /** The Worktree is gone. */
  "closed",
  /** The Worktree couldn't be created. */
  "failed",
]);
export type TaskState = z.infer<typeof taskState>;

export const commandRun = z.object({
  id: z.uuid(),
  kind: z.enum(["setup", "check"]),
  command: z.string(),
  state: z.enum(["running", "passed", "failed", "stopped"]),
  exitCode: z.int().nullable(),
  /** The trimmed tail: the last 100 lines and earlier error lines, at most 16 KiB. */
  output: z.string(),
  startedAt: z.int().nonnegative(),
  endedAt: z.int().nonnegative().nullable(),
});
export type CommandRun = z.infer<typeof commandRun>;

export const taskWorktree = z.object({
  path: z.string(),
  /** `loom/<slug>`. */
  branch: z.string(),
  baseBranch: z.string(),
  /** After closing: whether the branch held work that isn't in the base branch. */
  branchKept: z.boolean().nullable(),
  /** What happened while creating it, such as files `.worktreeinclude` copied. */
  notes: z.array(z.string()),
});
export type TaskWorktree = z.infer<typeof taskWorktree>;

export const task = z.object({
  id: taskId,
  projectId,
  title: z.string(),
  state: taskState,
  /** Null until the Worktree is reserved. */
  worktree: taskWorktree.nullable(),
  /** Null until the Session starts. */
  sessionId: sessionId.nullable(),
  /** The latest setup run, once it has ended. */
  setup: commandRun.nullable(),
  /** Why the last step failed, in words for the person. */
  lastError: z.string().nullable(),
  /** Milliseconds since the epoch. */
  createdAt: z.int().nonnegative(),
  updatedAt: z.int().nonnegative(),
});
export type Task = z.infer<typeof task>;

/** A task and the output of the setup that runs now, or ran last. */
export const taskSnapshot = z.object({ task, setupOutput: z.string() });
export type TaskSnapshot = z.infer<typeof taskSnapshot>;

export const taskDelta = z.discriminatedUnion("type", [
  z.object({ type: z.literal("task"), task }),
  /** More setup output, as printed. */
  z.object({ type: z.literal("output"), text: z.string() }),
  /** A new setup run starts: the output so far is cleared. */
  z.object({ type: z.literal("output-reset") }),
]);
export type TaskDelta = z.infer<typeof taskDelta>;

export const taskCreateInput = z.object({
  projectId,
  /** The first message, sent once setup is done. */
  text: z.string().trim().min(1).max(100_000),
  permissionMode: permissionMode.optional(),
  model: z.string().min(1).optional(),
});

export const taskRef = z.object({ taskId });

export const taskCloseInput = z.object({
  taskId,
  /** The person chose "Discard changes": uncommitted work in the Worktree is thrown away. */
  discard: z.boolean().optional(),
});

export const taskContract = defineContract({
  /** Every task, kept live, newest first. */
  list: procedure({ permission: "read", callers: ["person", "agent"] }).output(
    liveListOutput(task),
  ),
  /** One task and its setup output, kept live. */
  subscribe: procedure({ permission: "read", callers: ["person", "agent"] })
    .input(taskRef)
    .output(liveOutput(taskSnapshot, taskDelta)),
  /** Starts a task: a Worktree, its setup, then a Session working on `text`. */
  create: procedure({ permission: "operate", callers: ["person"] })
    .input(taskCreateInput)
    .output(task),
  /** Runs setup again after it failed. */
  retrySetup: procedure({ permission: "operate", callers: ["person"] })
    .input(taskRef)
    .output(task),
  /** Starts the Session although setup failed. */
  startAnyway: procedure({ permission: "operate", callers: ["person"] })
    .input(taskRef)
    .output(task),
  /**
   * Stops the Session and removes the Worktree, keeping its branch if the work
   * isn't in the base branch. CONFLICT when the Worktree has uncommitted
   * changes and `discard` isn't set.
   */
  close: procedure({ permission: "operate", callers: ["person"] })
    .input(taskCloseInput)
    .output(task),
});
