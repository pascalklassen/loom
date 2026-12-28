// What a Workspace's card in the tree says: its status at the title's right
// edge (a mark when it needs the person, its agent works, or it is ready to land;
// words when it failed; a spinner while Loom works on it; else how long ago it
// last moved), and its second line: the issue or PR
// it was made from, the state in words, how many threads when more than one,
// and the Check.

import {
  workspaceActions,
  workspaceStateFacts,
  type Session,
  type Workspace,
} from "@loom/contract";
import type { Status } from "@loom/ui/components/status";
import { stateLabel } from "../chats/session-state.tsx";
import { workspaceStateLabel } from "./workspace-state.tsx";

export type WorkspaceStatus =
  | { kind: "status"; status: Status }
  | { kind: "pill"; text: string }
  | { kind: "spinner"; label: string }
  | { kind: "age"; at: number };

/** `session` is the Session the Workspace shows (`workspaceSession`). */
export function workspaceStatus(workspace: Workspace, session?: Session): WorkspaceStatus {
  switch (workspace.state) {
    case "creating":
    case "setting-up":
    case "landing":
    case "closing":
      return { kind: "spinner", label: workspaceStateLabel(workspace) };
    case "setup-failed":
      return { kind: "pill", text: "Setup failed" };
    case "close-failed":
      return { kind: "pill", text: "Close failed" };
    case "failed":
      return { kind: "pill", text: "Couldn't start" };
    case "open":
      if (session?.state === "needs-you" || session?.state === "working") {
        return { kind: "status", status: session.state };
      }
      if (
        workspace.check?.state === "passed" &&
        workspaceActions(workspace, session).land.allowed
      ) {
        return { kind: "status", status: "ready" };
      }
      return { kind: "age", at: lastMoved(workspace, session) };
    case "closed":
      return { kind: "age", at: workspace.updatedAt };
  }
}

/** When the Workspace or the Session it shows last changed. */
export function lastMoved(workspace: Workspace, session?: Session): number {
  return Math.max(workspace.updatedAt, session?.updatedAt ?? 0);
}

/** The card's second line: "#12 · Idle · 3 threads · Check failed". */
export function workspaceDetail(
  workspace: Workspace,
  session: Session | undefined,
  threads: number,
): string {
  const parts = [stateWords(workspace, session)];
  // The Source, not the branch: a branch Loom makes repeats the title (docs/adr/0001-workspace-tree.md).
  if (workspace.source) parts.unshift(`#${workspace.source.number}`);
  if (threads > 1) parts.push(`${threads} threads`);
  if (!workspaceStateFacts[workspace.state].ended && workspace.check) {
    parts.push(checkWords[workspace.check.state]);
  }
  return parts.join(" · ");
}

const checkWords = {
  running: "Check running",
  passed: "Check passed",
  failed: "Check failed",
  stopped: "Check stopped",
} as const;

function stateWords(workspace: Workspace, session: Session | undefined): string {
  switch (workspace.state) {
    case "open":
      // Made without a first message: the person works in it, or starts a thread.
      if (!workspace.sessionId) return "No agent";
      if (!session) return "Starting";
      return session.state === "needs-you" ? "Waiting on you" : stateLabel(session);
    case "setup-failed":
      return workspace.setup?.exitCode != null
        ? `Setup exited with ${workspace.setup.exitCode}`
        : "Setup failed";
    case "closed":
      if (!workspace.landing) return "Closed";
      return workspace.landing.route === "pr" ? "Landed through PR" : "Landed locally";
    default:
      return workspaceStateLabel(workspace);
  }
}

/** The Sessions working in the Workspace's Worktree: its threads. */
export function threadCount(workspace: Workspace, sessions: readonly Session[]): number {
  return sessions.filter((session) => session.workspaceId === workspace.id).length;
}
