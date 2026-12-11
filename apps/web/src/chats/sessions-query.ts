// Every Session, live from the server (plan step 4.4). The list changes when
// a Session's state does, never for a streamed delta, so the sidebar and the
// palette that read it stay still while an answer streams.

import { useQuery } from "@tanstack/react-query";
import { applyListDelta, type ListDelta, type Session } from "@loom/contract";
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
