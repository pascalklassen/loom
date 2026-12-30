// A Workspace's state beside its title, as a tag. Once its Session exists, the
// Session's state says how the agent is doing.

import type { Session, Workspace } from "@loom/contract";
import { t } from "@loom/language";
import { StatusTag } from "@loom/ui/components/status";
import { SessionStateTag } from "../chats/session-state.tsx";
import { workspaceStateLabel, workspaceStatus } from "./workspace-summary.ts";

export function WorkspaceStateTag({
  workspace,
  session,
  unchanged = false,
}: {
  workspace: Workspace;
  /** The Session the Workspace shows (`workspaceSession`). */
  session?: Session | undefined;
  /** It is known to have changed nothing. */
  unchanged?: boolean;
}) {
  const status = workspaceStatus(workspace, session, { unchanged });
  if (status.kind === "status") return <StatusTag status={status.status} />;
  if (status.kind === "failure") return <StatusTag status="failed">{status.text}</StatusTag>;
  if (workspace.state === "open") {
    if (!workspace.sessionId)
      return <StatusTag status="quiet">{t("workspaces.state.noAgent")}</StatusTag>;
    if (session) return <SessionStateTag session={session} />;
  }
  return <StatusTag status="quiet">{workspaceStateLabel(workspace)}</StatusTag>;
}
