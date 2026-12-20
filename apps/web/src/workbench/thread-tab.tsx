// A thread as a tab in the main area, like a file: its Session's transcript
// and composer, under its title and state. The tab takes the Session's title.
// `thread:new` is a thread before it has a Session: the composer that starts
// one, in the place's Workspace or Project; it gives way to the thread's own
// tab once the first message is sent (`openThread`).

import type { Session } from "@loom/contract";
import { useEffect } from "react";
import { useComposerStore } from "../chats/composer-store.ts";
import { NewChatComposer, NewThreadComposer } from "../chats/composer.tsx";
import { SessionStateIcon, stateLabel } from "../chats/session-state.tsx";
import { useSessions } from "../chats/sessions-query.ts";
import { ThreadView } from "../chats/thread-view.tsx";
import { useTranscriptStatus } from "../chats/transcript-store.ts";
import { useProjects } from "../projects/projects-query.ts";
import { workspaceStateLabel } from "../workspaces/workspace-state.tsx";
import { useWorkspace } from "../workspaces/workspaces-query.ts";
import { Note } from "./note.tsx";
import { newThread } from "./panel-kinds.ts";
import type { PanelProps } from "./panels.tsx";
import { useWorkbenchPlace, type WorkbenchPlace } from "./place.ts";

export function ThreadTab({ params, setTitle, active }: PanelProps) {
  const place = useWorkbenchPlace();
  if (!params.path || params.path === newThread) return <NewThread place={place} />;
  return (
    <SessionThread sessionId={params.path} place={place} setTitle={setTitle} active={active} />
  );
}

function SessionThread({
  sessionId,
  place,
  setTitle,
  active,
}: {
  sessionId: string;
  place: WorkbenchPlace;
  setTitle?: (title: string) => void;
  active?: boolean;
}) {
  const sessions = useSessions();
  const session = sessions?.find((candidate) => candidate.id === sessionId);
  const here = session !== undefined && belongsTo(session, place);
  const title = here ? session.title : undefined;
  useEffect(() => {
    if (title) setTitle?.(title);
  }, [title, setTitle]);
  // Context from a menu goes to the thread whose tab shows.
  useEffect(() => {
    if (active && here) useComposerStore.getState().setAgentComposer(sessionId);
  }, [active, here, sessionId]);

  if (!sessions) return <Note busy>Loading the thread…</Note>;
  if (!here) {
    return (
      <Note>
        {place.workspaceId
          ? "That thread isn't in this Workspace. It may have been removed."
          : "That thread isn't in this Project. It may have been removed."}
      </Note>
    );
  }
  return <PlacedThread session={session} />;
}

/** A thread of the place, read in a column, in its checkout. */
function PlacedThread({ session }: { session: Session }) {
  const workspace = useWorkspace(session.workspaceId ?? "");
  const project = useProjects()?.find((candidate) => candidate.id === session.projectId);
  const checkout = session.workspaceId
    ? (workspace?.worktree?.path ?? null)
    : (project?.path ?? null);
  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-3xl flex-col">
      <ThreadView
        key={session.id}
        sessionId={session.id}
        checkout={checkout}
        header={<ThreadHeader session={session} />}
      />
    </div>
  );
}

/**
 * The thread's title and state, live. A Workspace's current thread says the
 * Workspace's state, which goes on past the thread's own (Landed, Closed), as
 * its page's header does.
 */
function ThreadHeader({ session }: { session: Session }) {
  const status = useTranscriptStatus(session.id);
  const workspace = useWorkspace(session.workspaceId ?? "");
  const current = workspace?.sessionId === session.id;
  return (
    <header className="flex min-h-10 shrink-0 items-center gap-1.5 border-b px-3">
      <SessionStateIcon session={session} />
      <h1 className="min-w-0 flex-1 truncate text-row font-medium text-strong">{session.title}</h1>
      <span
        data-testid={current ? "workspace-state" : "chat-state"}
        className="shrink-0 text-2xs whitespace-nowrap text-muted-foreground"
      >
        {status === "reconnecting"
          ? "Reconnecting…"
          : workspace && current
            ? workspaceStateLabel(workspace, session)
            : stateLabel(session)}
      </span>
    </header>
  );
}

/** A thread not started yet: the composer whose first message starts it. */
function NewThread({ place }: { place: WorkbenchPlace }) {
  if (!place.projectId) {
    return <Note>Choose a Workspace or a Project to start a thread in.</Note>;
  }
  return (
    <div className="flex h-full min-h-0 flex-col justify-end">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-1 px-4 pb-2">
        <h1 className="text-row font-medium text-strong">New thread</h1>
        {/* The composer's placeholder says where a Workspace's agent works. */}
        {!place.workspaceId && (
          <p className="text-row text-muted-foreground">A Chat in the Project's own folder.</p>
        )}
      </div>
      {place.workspaceId ? (
        <NewThreadComposer workspaceId={place.workspaceId} autoFocus />
      ) : (
        <div className="mx-auto w-full max-w-3xl px-3 pt-2 pb-3">
          <NewChatComposer projectId={place.projectId} autoFocus />
        </div>
      )}
    </div>
  );
}

/** Whether a Session is a thread of the place: its Workspace's, or its Project's Chat. */
function belongsTo(session: Session, place: WorkbenchPlace): boolean {
  if (place.workspaceId) return session.workspaceId === place.workspaceId;
  return session.projectId === place.projectId && !session.workspaceId;
}
