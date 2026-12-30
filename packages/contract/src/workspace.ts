// Workspaces: one change in one Project, made in its own Worktree by its
// Sessions, one working at a time.

import { z } from "zod";
import { permissionMode, reasoning } from "./agent.ts";
import { fileChange } from "./file-change.ts";
import { gitStatus } from "./git-status.ts";
import { liveListOutput } from "./live-list.ts";
import { liveOutput } from "./live.ts";
import { fromPages, mentionsDontFit, mentionsFit } from "./mention.ts";
import { defineContract, procedure } from "./procedure.ts";
import { projectId } from "./project.ts";
import {
  emptyMessage,
  messageAttachments,
  messageFields,
  saysSomething,
} from "./message-attachment.ts";
import { promptImages } from "./prompt-image.ts";
import { session, sessionId } from "./session.ts";
import { maxWorkspaceName } from "./title.ts";

export const workspaceId = z.uuid();

export const workspaceState = z.enum([
  /** The Worktree is being made. */
  "creating",
  /** The Project's setup command runs. */
  "setting-up",
  /** Setup exited non-zero or was cut off: retry it, or start anyway. */
  "setup-failed",
  /** Its first Session exists; the Sessions' own state says how the agent is doing. */
  "open",
  /** The change is going onto the base branch. */
  "landing",
  /** The Worktree is being removed. */
  "closing",
  /** The Worktree's removal failed or was cut off, with the error; Close retries it. */
  "close-failed",
  /** The Worktree is gone. */
  "closed",
  /** The Worktree couldn't be created. */
  "failed",
]);
export type WorkspaceState = z.infer<typeof workspaceState>;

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

/** The GitHub issue or PR a Workspace was made from. */
export const githubSource = z.object({
  kind: z.enum(["issue", "pr"]),
  number: z.int().positive(),
  title: z.string().min(1).max(1000),
  url: z.url(),
});
export type GithubSource = z.infer<typeof githubSource>;

/**
 * The Page a Workspace was started from. Only its id: what it is called, and whether it
 * is still there, the list of Pages and the Trash say.
 */
export const pageSource = z.object({ kind: z.literal("page"), pageId: z.uuid() });
export type PageSource = z.infer<typeof pageSource>;

/** What a Workspace was made from. */
export const workspaceSource = z.discriminatedUnion("kind", [githubSource, pageSource]);
export type WorkspaceSource = z.infer<typeof workspaceSource>;

export const workspaceWorktree = z.object({
  path: z.string(),
  /**
   * `<prefix>/<slug>` for a branch Loom made; a branch the person had (an
   * existing branch, or a PR's) keeps its own name.
   */
  branch: z.string(),
  baseBranch: z.string(),
  /** After closing: whether the branch held work that isn't in the base branch. */
  branchKept: z.boolean().nullable(),
  /** What happened while creating it, such as files `.worktreeinclude` copied. */
  notes: z.array(z.string()),
});
export type WorkspaceWorktree = z.infer<typeof workspaceWorktree>;

export const landingRoute = z.enum([
  /** Merged into the base branch on this machine. */
  "local",
  /** Pushed, and merged through a GitHub pull request. */
  "pr",
]);
export type LandingRoute = z.infer<typeof landingRoute>;

/** How a workspace's change reached the base branch. */
export const workspaceLanding = z.object({
  route: landingRoute,
  /** The squash commit on the base branch. */
  commit: z.string(),
  /** That commit's title. Absent for one from before Loom kept it: the workspace's own. */
  title: z.string().optional(),
  prUrl: z.string().nullable(),
  /** The person's words for landing without a green check. */
  checkOverride: z.string().nullable(),
  /** Milliseconds since the epoch. */
  at: z.int().nonnegative(),
  /** Something the person should know, such as a local base branch left behind. */
  note: z.string().nullable(),
});
export type WorkspaceLanding = z.infer<typeof workspaceLanding>;

export const maxWorkspaceResult = 2000;

/** What a landed workspace changed, in two or three sentences, for the Page it was started from. */
export const workspaceResult = z.discriminatedUnion("state", [
  /** Claude is at it. That ends by itself, with words or without. */
  z.object({ state: z.literal("writing") }),
  /** Claude's words, or the person's own. */
  z.object({ state: z.literal("written"), text: z.string().min(1) }),
]);
export type WorkspaceResult = z.infer<typeof workspaceResult>;

export const workspace = z.object({
  id: workspaceId,
  projectId,
  title: z.string(),
  state: workspaceState,
  /** The Page, issue or PR it was made from, if any. */
  source: workspaceSource.nullable(),
  /** Null until the Worktree is reserved. */
  worktree: workspaceWorktree.nullable(),
  /**
   * Its current Session, the one shown by default: the first until another
   * thread starts, then the newest. Null until the first starts.
   */
  sessionId: sessionId.nullable(),
  /** Set while it has a first message that no Session has got yet: one starts on it once setup is done. */
  firstMessageWaits: z.literal(true).optional(),
  /** How a chat started in it works, unless it picks its own: what it may do without asking, its model, its reasoning. */
  permissionMode: permissionMode.optional(),
  model: z.string().min(1).optional(),
  reasoning: reasoning.optional(),
  /** The latest setup run, once it has ended. */
  setup: commandRun.nullable(),
  /** The latest check run, running or ended. */
  check: commandRun.nullable(),
  /** Set once the workspace has landed. */
  landing: workspaceLanding.nullable(),
  /** Absent while there is none: a landed one then shows its commit's title (`commitTitle`). */
  result: workspaceResult.optional(),
  /**
   * Set while closing it without landing puts its Task's status back, unless someone
   * changed that meanwhile.
   */
  putsTaskBack: z.literal(true).optional(),
  /** Why the last step failed, in words for the person. */
  lastError: z.string().nullable(),
  /** Milliseconds since the epoch. */
  createdAt: z.int().nonnegative(),
  updatedAt: z.int().nonnegative(),
});
export type Workspace = z.infer<typeof workspace>;

/** The title a landed workspace's commit has. */
export const commitTitle = ({ title, landing }: Pick<Workspace, "title" | "landing">): string =>
  landing?.title ?? title;

/** The Workspaces started from a Page, the newest first. */
export function workspacesFrom(workspaces: readonly Workspace[], pageId: string): Workspace[] {
  return workspaces
    .filter(({ source }) => source?.kind === "page" && source.pageId === pageId)
    .toSorted((a, b) => b.createdAt - a.createdAt);
}

/** Which of a workspace's commands printed some output. */
export const workspaceCommand = z.enum(["setup", "check"]);
export type WorkspaceCommand = z.infer<typeof workspaceCommand>;

/**
 * A workspace, the output of its setup and check, as printed so far or stored
 * last, and its Sessions, newest first.
 */
export const workspaceSnapshot = z.object({
  workspace,
  output: z.object({ setup: z.string(), check: z.string() }),
  sessions: z.array(session),
});
export type WorkspaceSnapshot = z.infer<typeof workspaceSnapshot>;

export const workspaceDelta = z.discriminatedUnion("type", [
  z.object({ type: z.literal("workspace"), workspace }),
  /** More output, as printed. */
  z.object({ type: z.literal("output"), command: workspaceCommand, text: z.string() }),
  /** A new run starts: its output so far is cleared. */
  z.object({ type: z.literal("output-reset"), command: workspaceCommand }),
  /**
   * Files of its Worktree changed on disk, a short while after they did; sent
   * while the workspace has a subscriber.
   */
  z.object({ type: z.literal("files"), changes: z.array(fileChange).min(1) }),
  /**
   * Its Worktree is watched from now on. The watch starts a while after the
   * first subscriber does, and what changed in between was never told, so a
   * client reads its files and git status afresh.
   */
  z.object({ type: z.literal("watching") }),
  /**
   * Its Worktree's git status changed: recomputed a short while after its files
   * or its index change, and sent when it differs.
   */
  z.object({ type: z.literal("git-status"), status: gitStatus }),
  /** One of its Sessions started or changed. */
  z.object({ type: z.literal("session"), session }),
]);
export type WorkspaceDelta = z.infer<typeof workspaceDelta>;

export const workspaceCreateInput = z
  .object({
    projectId,
    /**
     * Its title as typed. Without one, the title is the Source's (a Page's as it is now), the
     * existing branch's, or the first message's first line.
     */
    name: z.string().trim().min(1).max(maxWorkspaceName).optional(),
    /** The first message, sent once setup is done. Without one, no Session starts. */
    text: z.string().trim().min(1).max(100_000).optional(),
    /** Images of the Project's checkout that go with the first message. */
    images: promptImages.optional(),
    /** Pictures and files of the person's that go with it. */
    attachments: messageAttachments.optional(),
    /** The Pages the person mentions in it, as in `session.create`. */
    ...fromPages,
    /**
     * The Page, issue or PR it is made from. A PR's Workspace works on the PR's own
     * branch. CONFLICT, with the code `page-has-workspace`, while the Page has an open
     * Workspace already.
     */
    source: workspaceSource.optional(),
    /** The branch it starts from and lands on; the Project's when absent. A PR's is the PR's base. */
    baseBranch: z.string().trim().min(1).max(250).optional(),
    /** A branch the person has, checked out as it is instead of a new one. */
    branch: z.string().trim().min(1).max(250).optional(),
    /** The new branch's exact name, instead of `<prefix>/<slug>`. */
    branchName: z.string().trim().min(1).max(250).optional(),
    /** Runs the Project's setup command first; true when absent. */
    runSetup: z.boolean().optional(),
    permissionMode: permissionMode.optional(),
    model: z.string().min(1).optional(),
    reasoning: reasoning.optional(),
  })
  .refine((it) => it.name ?? it.text ?? it.source ?? it.branch ?? it.attachments?.[0], {
    error: "Give the Workspace a name, a Source, a branch or a first message",
  })
  .refine((input) => !(input.branch && input.branchName), {
    error: "Check out an existing branch, or name a new one, not both",
  })
  .refine(({ text = "", ...along }) => mentionsFit({ text, ...along }), { error: mentionsDontFit })
  .refine(
    ({ text = "", ...along }) =>
      !(along.mentions ?? along.passages) || saysSomething({ text, ...along }),
    emptyMessage,
  );
export type WorkspaceCreateInput = z.infer<typeof workspaceCreateInput>;

export const workspaceRef = z.object({ workspaceId });

/** What a new Workspace can be made from, as the person types it. */
export const createFromQuery = z.object({
  projectId,
  /** Words, `#123`, `123`, or a GitHub issue or PR URL. */
  query: z.string().max(2048),
  /** Everything, GitHub's issues and PRs only, or branches only. */
  among: z.enum(["all", "github", "branches"]),
});
export type CreateFromQuery = z.infer<typeof createFromQuery>;

export const sourceItem = githubSource.extend({
  /** A PR's head branch, which its Workspace works on; null for an issue. */
  headBranch: z.string().nullable(),
  /** A PR from another repository: a Workspace can't be made from it yet. */
  fromFork: z.boolean(),
  /** An open Workspace already made from it. */
  workspaceId: workspaceId.nullable(),
});
export type SourceItem = z.infer<typeof sourceItem>;

export const branchItem = z.object({
  name: z.string(),
  /** Only origin has it; checking it out makes the local branch from origin's. */
  remoteOnly: z.boolean(),
  /** Where it is checked out, so it can't be picked: git checks a branch out in one place. */
  checkedOut: z
    .discriminatedUnion("kind", [
      z.object({ kind: z.literal("main") }),
      z.object({ kind: z.literal("workspace"), workspaceId }),
      z.object({ kind: z.literal("elsewhere"), path: z.string() }),
    ])
    .nullable(),
});
export type BranchItem = z.infer<typeof branchItem>;

/** Why gh couldn't search GitHub, so the dialog can say it in plain words. */
export const githubFailure = z.enum([
  /** gh isn't installed, or isn't on the server's PATH. */
  "no-gh",
  /** gh isn't signed in to GitHub: `gh auth login` mends it. */
  "signed-out",
  /** GitHub couldn't be reached: offline, or GitHub is down. */
  "unreachable",
  /** Anything else gh refused. */
  "failed",
]);
export type GithubFailure = z.infer<typeof githubFailure>;

export const createFromResults = z.object({
  /** Open issues and PRs, newest first; or the one a number or URL names. */
  items: z.array(sourceItem),
  branches: z.array(branchItem),
  /** A URL of another repository: the Project that holds it, if any. */
  elsewhere: z.object({ repo: z.string(), projectId: projectId.nullable() }).nullable(),
  /** Why GitHub couldn't be searched; null when it could. */
  githubError: githubFailure.nullable(),
});
export type CreateFromResults = z.infer<typeof createFromResults>;

export const baseBranches = z.object({
  /** The Project's base branch. */
  default: z.string(),
  /** origin's branches, then local ones origin lacks; the Project's first. */
  branches: z.array(z.object({ name: z.string(), remote: z.boolean() })),
  /** What goes before the slug of a branch Loom makes for the Project; null for none. */
  prefix: z.string().nullable(),
});
export type BaseBranches = z.infer<typeof baseBranches>;

/** A new thread: another Session in the workspace's Worktree, with its first message. */
export const workspaceStartSessionInput = z
  .object({
    workspaceId,
    ...messageFields,
    /** The workspace's own when absent. */
    permissionMode: permissionMode.optional(),
    /** The workspace's own when absent; null for the agent's default. */
    model: z.string().min(1).nullable().optional(),
    /** The same for how much it reasons. */
    reasoning: reasoning.nullable().optional(),
  })
  .refine(saysSomething, emptyMessage)
  .refine(mentionsFit, { error: mentionsDontFit });

export const workspaceLandInput = z.object({
  workspaceId,
  route: landingRoute,
  /** Lands without a green check; the person's reason, stored with the workspace. */
  checkOverride: z.string().trim().min(1).max(2000).optional(),
  /** The squash commit's title, and the PR's; the workspace's title when absent. */
  title: z.string().trim().min(1).max(200).optional(),
});

export const workspaceSetResultInput = z.object({
  workspaceId,
  /** Empty for none: the line then shows the commit's title. */
  text: z.string().trim().max(maxWorkspaceResult),
});

export const workspaceCloseInput = z.object({
  workspaceId,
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

/** A workspace's change: its Worktree against where it forked from the base branch. */
export const workspaceChanges = z.object({
  /** The commit the change is measured from. */
  base: z.string(),
  files: z.array(changedFile),
});
export type WorkspaceChanges = z.infer<typeof workspaceChanges>;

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

export const workspaceFileInput = z.object({ workspaceId, path: z.string().min(1) });

export const workspaceContract = defineContract({
  /** Every workspace, kept live, newest first. */
  list: procedure({ permission: "read", callers: ["person", "agent"] }).output(
    liveListOutput(workspace),
  ),
  /** One workspace and its setup output, kept live. */
  subscribe: procedure({ permission: "read", callers: ["person", "agent"] })
    .input(workspaceRef)
    .output(liveOutput(workspaceSnapshot, workspaceDelta)),
  /**
   * Starts a workspace: a Worktree, its setup, then a Session working on
   * `text`; without `text`, no Session starts.
   */
  create: procedure({ permission: "operate", callers: ["person"] })
    .input(workspaceCreateInput)
    .output(workspace),
  /** Runs setup again after it failed. */
  retrySetup: procedure({ permission: "operate", callers: ["person"] })
    .input(workspaceRef)
    .output(workspace),
  /**
   * What a new Workspace can be made from: GitHub's issues and PRs (through
   * gh; a failure is `githubError`, not an error) and the Project's branches.
   */
  createFrom: procedure({ permission: "read", callers: ["person"] })
    .input(createFromQuery)
    .output(createFromResults),
  /** The branches a new Workspace can start from. */
  baseBranches: procedure({ permission: "read", callers: ["person"] })
    .input(z.object({ projectId }))
    .output(baseBranches),
  /**
   * Runs the Project's setup in an open Workspace, again or for the first
   * time. CONFLICT when the Project has no setup command.
   */
  runSetup: procedure({ permission: "operate", callers: ["person"] })
    .input(workspaceRef)
    .output(workspace),
  /** Starts the Session although setup failed. */
  startAnyway: procedure({ permission: "operate", callers: ["person"] })
    .input(workspaceRef)
    .output(workspace),
  /** The workspace's Sessions, its threads, newest first. */
  sessions: procedure({ permission: "read", callers: ["person", "agent"] })
    .input(workspaceRef)
    .output(z.array(session)),
  /**
   * Starts another Session in the workspace's Worktree, working on `text`, and
   * makes it the workspace's current Session. CONFLICT, with the code
   * `another-session-working`, while another of its Sessions works.
   */
  startSession: procedure({ permission: "operate", callers: ["person"] })
    .input(workspaceStartSessionInput)
    .output(session),
  /** The files the workspace changed. CONFLICT once its Worktree is gone. */
  changes: procedure({ permission: "read", callers: ["person", "agent"] })
    .input(workspaceRef)
    .output(workspaceChanges),
  /** One changed file, before and now. */
  fileDiff: procedure({ permission: "read", callers: ["person", "agent"] })
    .input(workspaceFileInput)
    .output(fileDiff),
  /**
   * Runs the Project's check command in the Worktree. Returns once it has
   * started; its output streams on the workspace. CONFLICT while one runs, or when
   * the Project has no check command.
   */
  runCheck: procedure({ permission: "operate", callers: ["person"] })
    .input(workspaceRef)
    .output(workspace),
  /** Stops the check that runs now. */
  stopCheck: procedure({ permission: "operate", callers: ["person"] })
    .input(workspaceRef)
    .output(workspace),
  /** Sends the failed check's trimmed output to the workspace's Session, asking for a fix. */
  sendCheck: procedure({ permission: "operate", callers: ["person"] })
    .input(workspaceRef)
    .output(session),
  /**
   * Puts the workspace's change on the base branch as one squash commit, locally or
   * through a PR, then closes the workspace. A person only. CONFLICT without a green
   * check unless `checkOverride` says why, while the agent's turn runs, or when
   * the change conflicts with the base branch.
   */
  land: procedure({ permission: "operate", callers: ["person"] })
    .input(workspaceLandInput)
    .output(workspace),
  /**
   * Has the person's own words stand for what a landed workspace changed. What
   * Claude may still be writing about it is dropped. CONFLICT before it has landed.
   */
  setResult: procedure({ permission: "operate", callers: ["person"] })
    .input(workspaceSetResultInput)
    .output(workspace),
  /**
   * Stops every Session and removes the Worktree, keeping its branch if the work
   * isn't in the base branch. CONFLICT when the Worktree has uncommitted
   * changes and `discard` isn't set.
   */
  close: procedure({ permission: "operate", callers: ["person"] })
    .input(workspaceCloseInput)
    .output(workspace),
});
