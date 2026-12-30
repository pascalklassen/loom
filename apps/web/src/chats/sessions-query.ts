// Every Session, live from the server. The list changes when a Session's state
// does, never for a streamed delta, so the sidebar and the palette that read it
// stay still while an answer streams.

import { t } from "@loom/language";
import { useQuery } from "@tanstack/react-query";
import {
  applyListDelta,
  midTurn,
  workspaceSession,
  type ListDelta,
  type Session,
  type Workspace,
} from "@loom/contract";
import { liveQueryOptions, streamOf } from "../live/live-query.ts";
import { useProjects } from "../projects/projects-query.ts";
import { client } from "../rpc/client.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";

export const sessionsQuery = liveQueryOptions<Session[], ListDelta<Session>>({
  queryKey: ["session", "list"],
  open: (resumeFrom, signal) =>
    streamOf(client.session.list(undefined, { lastEventId: resumeFrom, signal })),
  apply: applyListDelta,
});

/** The live list adds a new Session at its end, so what reads it puts it in order. */
const newestFirst = (sessions: Session[]) => sessions.toSorted((a, b) => b.createdAt - a.createdAt);

/** Every Session, newest first, or undefined until the first snapshot. */
export function useSessions(): Session[] | undefined {
  return useQuery({ ...sessionsQuery, select: newestFirst }).data;
}

/** The Sessions that wait on the person, the one that began to last first. */
export function waitingNewestFirst(sessions: readonly Session[]): Session[] {
  return sessions
    .filter((session) => session.state === "needs-you")
    .toSorted((a, b) => b.updatedAt - a.updatedAt);
}

/** What a chat is in, in words: "loom › Make it fit a phone", or "All Projects". */
export function usePlaceOfChat(): (chat: Session) => string {
  const projects = useProjects() ?? [];
  const workspaces = useQuery(workspacesQuery).data ?? [];
  return ({ projectId, workspaceId }) => {
    if (projectId === null) return t("things.allProjects");
    return [
      projects.find(({ id }) => id === projectId)?.name,
      workspaces.find(({ id }) => id === workspaceId)?.title,
    ]
      .filter(Boolean)
      .join(" › ");
  };
}

/** A Project's own Chats, newest first; workspace Sessions are listed under their workspace. */
export function useProjectChats(projectId: string): Session[] {
  return (
    useQuery({
      ...sessionsQuery,
      select: (sessions) =>
        newestFirst(
          sessions.filter((session) => session.projectId === projectId && !session.workspaceId),
        ),
    }).data ?? []
  );
}

/**
 * The Session a workspace shows: the one working in its Worktree, if any, else
 * its current one.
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
 * The chat working in a Workspace's Worktree other than `exceptId`, if any:
 * while it works, no other chat there may start a turn.
 */
export function useWorkingChat(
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
              midTurn(session.state),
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

/** How many Sessions wait on the person; undefined until the first snapshot. */
export function useNeedsYouCount(): number | undefined {
  return useQuery({
    ...sessionsQuery,
    select: (sessions) => sessions.filter((session) => session.state === "needs-you").length,
  }).data;
}
