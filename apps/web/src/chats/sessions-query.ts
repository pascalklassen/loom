// Every Session, live from the server (plan step 4.4). The list changes when
// a Session's state does, never for a streamed delta, so the sidebar and the
// palette that read it stay still while an answer streams.

import { useQuery } from "@tanstack/react-query";
import {
  applyListDelta,
  workspaceSession,
  type ListDelta,
  type Session,
  type Workspace,
} from "@loom/contract";
import { liveQueryOptions, streamOf } from "../live/live-query.ts";
import { client } from "../rpc/client.ts";

export const sessionsQuery = liveQueryOptions<Session[], ListDelta<Session>>({
  queryKey: ["session", "list"],
  open: (resumeFrom, signal) =>
    streamOf(client.session.list(undefined, { lastEventId: resumeFrom, signal })),
  apply: applyListDelta,
});

/** Every Session, newest first, or undefined until the first snapshot. */
export function useSessions(): Session[] | undefined {
  return useQuery(sessionsQuery).data;
}

/** A Project's own Chats, newest first; workspace Sessions are listed under their workspace. */
export function useProjectChats(projectId: string): Session[] {
  return (
    useQuery({
      ...sessionsQuery,
      select: (sessions) =>
        sessions.filter((session) => session.projectId === projectId && !session.workspaceId),
    }).data ?? []
  );
}

/** A workspace's Sessions, its threads, newest first. */
export function useWorkspaceThreads(workspaceId: string): Session[] {
  return (
    useQuery({
      ...sessionsQuery,
      select: (sessions) => sessions.filter((session) => session.workspaceId === workspaceId),
    }).data ?? []
  );
}

/**
 * The Session a workspace shows: the one working in its Worktree, if any, else
 * its current one (docs/decisions/workspaces.md).
 */
export function useWorkspaceSession(
  workspace: Pick<Workspace, "id" | "sessionId"> | undefined,
): Session | undefined {
  return useQuery({
    ...sessionsQuery,
    select: (sessions) => (workspace ? workspaceSession(workspace, sessions) : undefined),
  }).data;
}

/**
 * The thread working in a workspace's Worktree other than `exceptId`, if any:
 * while it works, no other thread there may start a turn.
 */
export function useWorkingThread(
  workspaceId: string | undefined,
  exceptId?: string,
): Session | undefined {
  return useQuery({
    ...sessionsQuery,
    select: (sessions) =>
      workspaceId
        ? sessions.find(
            (session) =>
              session.workspaceId === workspaceId &&
              session.id !== exceptId &&
              (session.state === "working" || session.state === "needs-you"),
          )
        : undefined,
  }).data;
}

/** One Session from the list, or undefined. */
export function useSession(sessionId: string | null | undefined): Session | undefined {
  return useQuery({
    ...sessionsQuery,
    select: (sessions) => sessions.find((session) => session.id === sessionId),
  }).data;
}

/** How many Sessions wait on the person; 0 until the first snapshot. */
export function useNeedsYouCount(): number {
  return (
    useQuery({
      ...sessionsQuery,
      select: (sessions) => sessions.filter((session) => session.state === "needs-you").length,
    }).data ?? 0
  );
}
