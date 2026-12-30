// How a Workspace is doing, for a row that stands for it: its status (it needs
// the person, its agent works, it is ready to land, it failed, Loom works on
// it, or else when it last moved), and a line of words where there is room for
// one: the issue or PR it was made from, the state, how many chats when more
// than one, and the Check.

import {
  workspaceActions,
  workspaceStateFacts,
  type Session,
  type Workspace,
} from "@loom/contract";
import { t } from "@loom/language";
import type { Status } from "@loom/ui/components/status";
import { stateLabel } from "../chats/session-state.tsx";

export type WorkspaceStatus =
  | { kind: "status"; status: Status }
  | { kind: "failure"; text: string }
  | { kind: "spinner"; label: string }
  | { kind: "age"; at: number };

/** A Workspace's state in words; once its Session exists, how the agent is doing. */
export function workspaceStateLabel(
  workspace: Pick<Workspace, "state"> & { landing?: Workspace["landing"] },
  session?: Session,
): string {
  switch (workspace.state) {
    case "creating":
      return t("workspaces.state.creating");
    case "setting-up":
      return t("workspaces.state.settingUp");
    case "setup-failed":
      return t("workspaces.state.setupFailed");
    case "open":
      return session ? stateLabel(session) : t("workspaces.state.starting");
    case "landing":
      return t("workspaces.state.landing");
    case "closing":
      return t("workspaces.state.closing");
    case "close-failed":
      return t("workspaces.state.closeFailed");
    case "closed":
      return t(workspace.landing ? "workspaces.state.landed" : "workspaces.state.closed");
    case "failed":
      return t("workspaces.state.failed");
  }
}

/**
 * `session` is the Session the Workspace shows (`workspaceSession`). With
 * `unchanged`, it is known to have changed nothing, so there is nothing to land.
 */
export function workspaceStatus(
  workspace: Workspace,
  session?: Session,
  { unchanged = false }: { unchanged?: boolean } = {},
): WorkspaceStatus {
  switch (workspace.state) {
    case "creating":
    case "setting-up":
    case "landing":
    case "closing":
      return { kind: "spinner", label: workspaceStateLabel(workspace) };
    case "setup-failed":
      return { kind: "failure", text: t("workspaces.state.setupFailed") };
    case "close-failed":
      return { kind: "failure", text: t("workspaces.state.closeFailed") };
    case "failed":
      return { kind: "failure", text: t("workspaces.state.failed") };
    case "open":
      if (session?.state === "needs-you" || session?.state === "working") {
        return { kind: "status", status: session.state };
      }
      if (
        !unchanged &&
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

/** The state in a line of words: "#12 · Idle · 3 chats · Check failed". */
export function workspaceDetail(
  workspace: Workspace,
  session: Session | undefined,
  chats: number,
): string {
  const parts = [stateWords(workspace, session)];
  // The Source, not the branch: a branch Loom makes repeats the title (docs/adr/0001-workspace-tree.md).
  // A Page does so too.
  const { source } = workspace;
  if (source && source.kind !== "page") parts.unshift(`#${source.number}`);
  if (chats > 1) parts.push(t("workspaces.state.chats", { count: chats }));
  if (!workspaceStateFacts[workspace.state].ended && workspace.check) {
    parts.push(t(`workspaces.state.check.${workspace.check.state}`));
  }
  return parts.join(" · ");
}

function stateWords(workspace: Workspace, session: Session | undefined): string {
  switch (workspace.state) {
    case "open":
      // Made without a first message: the person works in it, or starts a chat.
      if (!workspace.sessionId) return t("workspaces.state.noAgent");
      if (!session) return t("workspaces.state.starting");
      return session.state === "needs-you"
        ? t("workspaces.state.waitingOnYou")
        : stateLabel(session);
    case "setup-failed":
      return workspace.setup?.exitCode != null
        ? t("workspaces.state.setupExited", { code: String(workspace.setup.exitCode) })
        : t("workspaces.state.setupFailed");
    case "closed":
      if (!workspace.landing) return t("workspaces.state.closed");
      return t(
        workspace.landing.route === "pr"
          ? "workspaces.state.landedPr"
          : "workspaces.state.landedHere",
      );
    default:
      return workspaceStateLabel(workspace);
  }
}

/** How many Sessions work in the Workspace's Worktree: its chats. */
export function chatCount(workspace: Workspace, sessions: readonly Session[]): number {
  return sessions.filter((session) => session.workspaceId === workspace.id).length;
}
