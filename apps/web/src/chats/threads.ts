// Where a thread opens: the workbench at the thread's place, its Workspace or
// its Project's main checkout, with `?thread=` naming the Session. The wide
// workbench opens it as a tab; `?panel=agent` asks a phone to show its Agent
// panel in place of whatever showed, and the wide workbench ignores it.

import type { Session } from "@loom/contract";

type ThreadSession = Pick<Session, "id" | "projectId" | "workspaceId">;

/** The link that opens `session`'s thread in the workbench. */
export function threadLink(session: ThreadSession) {
  const search = ({ panel: _asked, ...prev }: Record<string, unknown>) => ({
    ...prev,
    thread: session.id,
    panel: "agent" as const,
  });
  return session.workspaceId
    ? ({
        to: "/projects/$projectId/workspaces/$workspaceId",
        params: { projectId: session.projectId, workspaceId: session.workspaceId },
        search,
      } as const)
    : ({ to: "/projects/$projectId", params: { projectId: session.projectId }, search } as const);
}

/** The link back to a Project's threads, with none open. */
export function projectThreadsLink(projectId: string) {
  return {
    to: "/projects/$projectId",
    params: { projectId },
    search: (prev: Record<string, unknown>) => ({ ...prev, thread: undefined }),
  } as const;
}
