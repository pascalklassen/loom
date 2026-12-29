// The Workspace lifecycle: what each Workspace state means, and which Workspace
// actions a Workspace allows now. The server enforces it; clients read it to
// decide what to offer, so every tier answers from this one table.

import { z } from "zod";
import { midTurn, type Session } from "./session.ts";
import { workspacesFrom, type Workspace, type WorkspaceState } from "./workspace.ts";

/** Something a person can do to a Workspace. Each is named after its procedure. */
export const workspaceAction = z.enum([
  /**
   * Read the Worktree: review the changes (`changes` and `fileDiff`) and read
   * its files (`files.tree` and `files.read`).
   */
  "changes",
  "runCheck",
  "stopCheck",
  "sendCheck",
  "land",
  "close",
  "retrySetup",
  "startAnyway",
  /** Run the Project's setup again in an open Workspace, or for the first time when it was skipped. */
  "runSetup",
  /**
   * Change the Worktree's index: stage and unstage files (`git.stage`,
   * `git.unstage`, `git.stageAll`, `git.unstageAll`). The person's own git on
   * the workspace branch is for an open Workspace only.
   */
  "stage",
  /** Save a file into the Worktree (`files.save`). */
  "save",
  /** Start another thread: a Session in the Worktree (`startSession`). */
  "startSession",
  /**
   * Commit what is staged onto the workspace branch (`git.commit`), and draft
   * its message from the staged diff (`git.draftMessage`).
   */
  "commit",
]);
export type WorkspaceAction = z.infer<typeof workspaceAction>;

/** Why a Workspace refuses an action. A refusal on the wire carries one of these. */
export const workspaceRefusal = z.enum([
  /** The Workspace is busy: being created, set up, landed or closed. */
  "in-progress",
  /** The Workspace is closed, or failed. */
  "workspace-ended",
  /** The Workspace isn't in the state the action needs: setup didn't fail, no Check runs. */
  "not-ready",
  /** The Workspace's agent hasn't started, or its Session isn't known yet. */
  "agent-not-started",
  /** The agent's turn is running or waits on a Waiting point. */
  "agent-working",
  /** A Check is running. */
  "check-running",
  /** The last Check neither failed nor was stopped. */
  "no-failed-check",
  // The server alone knows these; the lifecycle never gives them.
  /** Closing would lose uncommitted changes; close again with discard. */
  "uncommitted-changes",
  /** The last Check didn't pass on these files; land with an override. */
  "check-not-green",
  /** The Project has no check command. */
  "no-check-command",
  /** The Workspace's Worktree is gone. */
  "worktree-gone",
  /** The path names a file outside the checkout: absolute, through `..`, or through a link. */
  "outside-checkout",
  /** The file is in a Project's main checkout, which is read-only. */
  "main-checkout",
  /** The file changed on disk since the draft being saved started from it. */
  "changed-on-disk",
  /**
   * Another Session works in the Worktree, and only one may at a time: stop it,
   * or wait for its turn to end.
   */
  "another-session-working",
  /** Nothing is staged, so there is nothing to commit or to draft a message for. */
  "nothing-staged",
  /** A merge left files unresolved; staging them marks them resolved, then the commit can go. */
  "unresolved-conflicts",
  /**
   * The hunk to stage or unstage no longer applies: the file, the index or
   * HEAD changed since its diff was read. Read the diff again.
   */
  "stale-hunk",
  /** The Page to start from is the Source of a Workspace that is still open. */
  "page-has-workspace",
]);
export type WorkspaceRefusal = z.infer<typeof workspaceRefusal>;

/** The data of a CONFLICT a Workspace procedure refuses with, when it has a reason. */
export const workspaceRefusalData = z.object({ reason: workspaceRefusal });
export type WorkspaceRefusalData = z.infer<typeof workspaceRefusalData>;

export interface WorkspaceStateFacts {
  /** Work on the Workspace is in progress; it isn't waiting on the person. */
  busy: boolean;
  /** The Workspace is over: closed, or it couldn't start. Nothing more happens to it. */
  ended: boolean;
  /**
   * What a Workspace left in this state becomes after a restart, when its
   * Worktree is as the state expects. Otherwise the Worktree decides: one
   * whose removal had finished is `closed`; one left being made, or setting
   * up, is `setup-failed` if the Worktree is ready, and `failed` if it isn't.
   */
  afterRestart: WorkspaceState;
}

export const workspaceStateFacts: Readonly<Record<WorkspaceState, WorkspaceStateFacts>> = {
  creating: { busy: true, ended: false, afterRestart: "failed" },
  "setting-up": { busy: true, ended: false, afterRestart: "setup-failed" },
  "setup-failed": { busy: false, ended: false, afterRestart: "setup-failed" },
  open: { busy: false, ended: false, afterRestart: "open" },
  landing: { busy: true, ended: false, afterRestart: "open" },
  closing: { busy: true, ended: false, afterRestart: "close-failed" },
  "close-failed": { busy: false, ended: false, afterRestart: "close-failed" },
  closed: { busy: false, ended: true, afterRestart: "closed" },
  failed: { busy: false, ended: true, afterRestart: "failed" },
};

/**
 * The Workspace a Page has open, of which there is at most one: the database holds that
 * (`one_open_workspace_of_a_page`), by the same states that `ended` says are over.
 */
export function openWorkspaceFrom(
  workspaces: readonly Workspace[],
  pageId: string,
): Workspace | undefined {
  return workspacesFrom(workspaces, pageId).find(({ state }) => !workspaceStateFacts[state].ended);
}

export type WorkspaceActionAnswer =
  | { allowed: true }
  | { allowed: false; reason: WorkspaceRefusal };

/** What the lifecycle reads from a Workspace. */
export type WorkspaceFacts = Pick<Workspace, "state" | "sessionId" | "check">;

/**
 * The Session a Workspace shows: the one working in its Worktree, if any, else
 * its current Session. `sessions` may hold other Workspaces' Sessions too;
 * undefined when the shown one isn't among them.
 */
export function workspaceSession<S extends Pick<Session, "id" | "state" | "workspaceId">>(
  workspace: Pick<Workspace, "id" | "sessionId">,
  sessions: readonly S[],
): S | undefined {
  return (
    sessions.find((session) => session.workspaceId === workspace.id && midTurn(session.state)) ??
    sessions.find((session) => session.id === workspace.sessionId)
  );
}

/**
 * Every Workspace action, allowed or withheld with its reason. `session` is the
 * Session the Workspace shows (`workspaceSession`); a client that hasn't
 * loaded it yet passes nothing.
 */
export function workspaceActions(
  workspace: WorkspaceFacts,
  session?: Pick<Session, "state">,
): Record<WorkspaceAction, WorkspaceActionAnswer> {
  const checkRunning = workspace.check?.state === "running";
  const checkFailed = workspace.check?.state === "failed" || workspace.check?.state === "stopped";
  const worktreeReady = ["setup-failed", "open"] as const;

  return {
    changes: answer(gate(workspace.state, worktreeReady)),
    runCheck: answer(
      gate(workspace.state, worktreeReady) ?? (checkRunning ? "check-running" : null),
    ),
    stopCheck: answer(gate(workspace.state, worktreeReady) ?? (checkRunning ? null : "not-ready")),
    sendCheck: answer(
      gate(workspace.state, worktreeReady) ??
        (workspace.sessionId ? null : "agent-not-started") ??
        (checkFailed ? null : "no-failed-check"),
    ),
    land: answer(
      gate(workspace.state, ["open"]) ??
        // Without a Session the person made the change by hand; with one, a
        // client that hasn't loaded it can't know whether it works.
        (workspace.sessionId && !session ? "agent-not-started" : null) ??
        (midTurn(session?.state) ? "agent-working" : null) ??
        (checkRunning ? "check-running" : null),
    ),
    close: answer(gate(workspace.state, ["setting-up", "setup-failed", "open", "close-failed"])),
    retrySetup: answer(gate(workspace.state, ["setup-failed"])),
    startAnyway: answer(gate(workspace.state, ["setup-failed"])),
    runSetup: answer(
      gate(workspace.state, ["open"]) ??
        (workspace.sessionId && !session ? "agent-not-started" : null) ??
        (midTurn(session?.state) ? "agent-working" : null) ??
        (checkRunning ? "check-running" : null),
    ),
    stage: answer(gate(workspace.state, ["open"])),
    save: answer(gate(workspace.state, ["open"])),
    startSession: answer(gate(workspace.state, ["open"])),
    commit: answer(gate(workspace.state, ["open"])),
  };
}

/** Refuses a Workspace whose state isn't one of `allowed`, for the reason its state gives. */
function gate(state: WorkspaceState, allowed: readonly WorkspaceState[]): WorkspaceRefusal | null {
  if (allowed.includes(state)) return null;
  if (workspaceStateFacts[state].ended) return "workspace-ended";
  if (workspaceStateFacts[state].busy) return "in-progress";
  return "not-ready";
}

function answer(reason: WorkspaceRefusal | null): WorkspaceActionAnswer {
  return reason ? { allowed: false, reason } : { allowed: true };
}
