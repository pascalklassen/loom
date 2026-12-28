// Workspaces as rows on their Project's page: how each is doing, or how it ended.

import {
  workspaceSession,
  workspaceStateFacts,
  type Session,
  type Workspace,
} from "@loom/contract";
import { StatusTag } from "@loom/ui/components/status";
import { GitPullRequestArrow } from "lucide-react";
import { useSessions } from "../chats/sessions-query.ts";
import { workspaceLink } from "../shell/links.ts";
import { PageRow, PageRows, QuietStatus } from "../shell/page-rows.tsx";
import { chatCount, lastMoved, workspaceDetail, workspaceStatus } from "./workspace-summary.ts";

export function WorkspaceRows({
  workspaces,
  label,
}: {
  workspaces: readonly Workspace[];
  label: string;
}) {
  const sessions = useSessions() ?? [];
  return (
    <PageRows label={label}>
      {workspaces.map((workspace) => {
        const session = workspaceSession(workspace, sessions);
        const { ended } = workspaceStateFacts[workspace.state];
        return (
          <PageRow
            key={workspace.id}
            icon={<GitPullRequestArrow aria-hidden />}
            title={workspace.title}
            link={workspaceLink(workspace)}
            status={
              ended ? (
                <QuietStatus>
                  {workspaceDetail(workspace, undefined, chatCount(workspace, sessions))}
                </QuietStatus>
              ) : (
                <WorkspaceStatus workspace={workspace} session={session} />
              )
            }
            at={ended ? workspace.updatedAt : lastMoved(workspace, session)}
          />
        );
      })}
    </PageRows>
  );
}

function WorkspaceStatus({
  workspace,
  session,
}: {
  workspace: Workspace;
  session: Session | undefined;
}) {
  const status = workspaceStatus(workspace, session);
  switch (status.kind) {
    case "status":
      return <StatusTag status={status.status} />;
    case "failure":
      return <QuietStatus failed>{status.text}</QuietStatus>;
    case "spinner":
      return <QuietStatus>{status.label}</QuietStatus>;
    case "age":
      return null;
  }
}
