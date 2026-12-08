// Tasks (plan step 5.3, docs/decisions/tasks.md): one change in one Project,
// made in its own Worktree by one Session.

import { z } from "zod";
import { permissionMode } from "./agent.ts";
import { liveListOutput } from "./live-list.ts";
import { liveOutput } from "./live.ts";
import { defineContract, procedure } from "./procedure.ts";
import { projectId } from "./project.ts";
import { session, sessionId } from "./session.ts";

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
  /** The change is going onto the base branch (docs/decisions/landing.md). */
  "landing",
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

export const landingRoute = z.enum([
  /** Merged into the base branch on this machine. */
  "local",
  /** Pushed, and merged through a GitHub pull request. */
  "pr",
]);
export type LandingRoute = z.infer<typeof landingRoute>;

/** How a task's change reached the base branch. */
export const taskLanding = z.object({
  route: landingRoute,
  /** The squash commit on the base branch. */
  commit: z.string(),
  prUrl: z.string().nullable(),
  /** The person's words for landing without a green check. */
  checkOverride: z.string().nullable(),
  /** Milliseconds since the epoch. */
  at: z.int().nonnegative(),
  /** Something the person should know, such as a local base branch left behind. */
  note: z.string().nullable(),
});
export type TaskLanding = z.infer<typeof taskLanding>;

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
  /** The latest check run, running or ended (plan step 5.5). */
  check: commandRun.nullable(),
  /** Set once the task has landed. */
  landing: taskLanding.nullable(),
  /** Why the last step failed, in words for the person. */
  lastError: z.string().nullable(),
  /** Milliseconds since the epoch. */
  createdAt: z.int().nonnegative(),
  updatedAt: z.int().nonnegative(),
});
export type Task = z.infer<typeof task>;

/** Which of a task's commands printed some output. */
export const taskCommand = z.enum(["setup", "check"]);
export type TaskCommand = z.infer<typeof taskCommand>;

/** A task and the output of its setup and check, as printed so far or stored last. */
export const taskSnapshot = z.object({
  task,
  output: z.object({ setup: z.string(), check: z.string() }),
});
export type TaskSnapshot = z.infer<typeof taskSnapshot>;

export const taskDelta = z.discriminatedUnion("type", [
  z.object({ type: z.literal("task"), task }),
  /** More output, as printed. */
  z.object({ type: z.literal("output"), command: taskCommand, text: z.string() }),
  /** A new run starts: its output so far is cleared. */
  z.object({ type: z.literal("output-reset"), command: taskCommand }),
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

export const taskLandInput = z.object({
  taskId,
  route: landingRoute,
  /** Lands without a green check; the person's reason, stored with the task. */
  checkOverride: z.string().trim().min(1).max(2000).optional(),
  /** The squash commit's title, and the PR's; the task's title when absent. */
  title: z.string().trim().min(1).max(200).optional(),
});

export const taskCloseInput = z.object({
  taskId,
  /** The person chose "Discard changes": uncommitted work in the Worktree is thrown away. */
  discard: z.boolean().optional(),
});

export const changedFile = z.object({
  /** Relative to the repository root, with forward slashes. */
  path: z.string(),
  /** A renamed file's earlier path. */
  oldPath: z.string().optional(),
  status: z.enum(["added", "modified", "deleted", "renamed"]),
  additions: z.int().nonnegative(),
  deletions: z.int().nonnegative(),
  binary: z.boolean(),
});
export type ChangedFile = z.infer<typeof changedFile>;

/** A task's change: its Worktree against where it forked from the base branch. */
export const taskChanges = z.object({
  /** The commit the change is measured from. */
  base: z.string(),
  files: z.array(changedFile),
});
export type TaskChanges = z.infer<typeof taskChanges>;

export const fileDiff = z.object({
  path: z.string(),
  /** Null when the file is new. */
  original: z.string().nullable(),
  /** Null when the file was deleted. */
  modified: z.string().nullable(),
  /** Why the text isn't shown, when it isn't. */
  unshown: z.enum(["binary", "too-large"]).nullable(),
});
export type FileDiff = z.infer<typeof fileDiff>;

/** A person's note on lines of the changed file, for the agent. */
export const reviewNote = z.object({
  path: z.string().min(1),
  /** Lines of the file as it is now, from 1. */
  startLine: z.int().positive(),
  endLine: z.int().positive(),
  comment: z.string().trim().min(1).max(10_000),
});
export type ReviewNote = z.infer<typeof reviewNote>;

export const taskFileInput = z.object({ taskId, path: z.string().min(1) });

export const taskNotesInput = z.object({
  taskId,
  notes: z.array(reviewNote).min(1).max(200),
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
  /** The files the task changed. CONFLICT once its Worktree is gone. */
  changes: procedure({ permission: "read", callers: ["person", "agent"] })
    .input(taskRef)
    .output(taskChanges),
  /** One changed file, before and now. */
  fileDiff: procedure({ permission: "read", callers: ["person", "agent"] })
    .input(taskFileInput)
    .output(fileDiff),
  /**
   * Sends review notes to the task's Session as one message of `File:`,
   * `Lines:` and `User comment:` blocks.
   */
  sendNotes: procedure({ permission: "operate", callers: ["person"] })
    .input(taskNotesInput)
    .output(session),
  /**
   * Runs the Project's check command in the Worktree. Returns once it has
   * started; its output streams on the task. CONFLICT while one runs, or when
   * the Project has no check command.
   */
  runCheck: procedure({ permission: "operate", callers: ["person"] })
    .input(taskRef)
    .output(task),
  /** Stops the check that runs now. */
  stopCheck: procedure({ permission: "operate", callers: ["person"] })
    .input(taskRef)
    .output(task),
  /** Sends the failed check's trimmed output to the task's Session, asking for a fix. */
  sendCheck: procedure({ permission: "operate", callers: ["person"] })
    .input(taskRef)
    .output(session),
  /**
   * Puts the task's change on the base branch as one squash commit, locally or
   * through a PR, then closes the task. A person only. CONFLICT without a green
   * check unless `checkOverride` says why, while the agent's turn runs, or when
   * the change conflicts with the base branch.
   */
  land: procedure({ permission: "operate", callers: ["person"] })
    .input(taskLandInput)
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
