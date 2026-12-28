// A chat as a page: its Session's transcript and composer, under its title and
// state, in one reading column. A chat of a Project works in the Project's own
// folder, a chat of a Workspace in its Worktree; a Workspace's current chat is
// on the Workspace's own page instead (`workspace-page.tsx`).

import type { Session } from "@loom/contract";
import { useEffect } from "react";
import { useProjects } from "../projects/projects-query.ts";
import { CodeButton } from "../shell/code-button.tsx";
import type { Checkout } from "../shell/links.ts";
import { Note } from "../shell/note.tsx";
import { TopBarEnd } from "../shell/top-bar.tsx";
import { useWorkspace } from "../workspaces/workspaces-query.ts";
import { ChatColumn } from "./chat-column.tsx";
import { NewChatComposer, NewWorkspaceChatComposer } from "./composer.tsx";
import { rememberChat } from "./last-chat.ts";
import { SessionStateTag } from "./session-state.tsx";
import { useSessions } from "./sessions-query.ts";
import { ThreadView } from "./thread-view.tsx";
import { useTranscriptStatus } from "./transcript-store.ts";

export function ChatPage({ chatId, checkout }: { chatId: string; checkout: Checkout }) {
  const sessions = useSessions();
  const session = sessions?.find((candidate) => candidate.id === chatId);
  const here = session !== undefined && belongsTo(session, checkout);
  return (
    <>
      <TopBarEnd>
        <CodeButton checkout={checkout} />
      </TopBarEnd>
      {!sessions ? (
        <Note busy>Loading the chat…</Note>
      ) : !here ? (
        <Note>
          {checkout.workspaceId
            ? "That chat isn't in this Workspace. It may have been removed."
            : "That chat isn't in this Project. It may have been removed."}
        </Note>
      ) : (
        <OpenChat key={session.id} session={session} />
      )}
    </>
  );
}

function OpenChat({ session }: { session: Session }) {
  const workspace = useWorkspace(session.workspaceId ?? "");
  const project = useProjects()?.find((candidate) => candidate.id === session.projectId);
  const folder = session.workspaceId
    ? (workspace?.worktree?.path ?? null)
    : (project?.path ?? null);
  const { id, projectId, workspaceId } = session;
  useEffect(() => rememberChat({ projectId, workspaceId }, id), [id, projectId, workspaceId]);
  return (
    <ThreadView
      sessionId={session.id}
      checkout={folder}
      header={<ChatHeader session={session} />}
    />
  );
}

/** The chat's title and state, live. */
function ChatHeader({ session }: { session: Session }) {
  const status = useTranscriptStatus(session.id);
  return (
    <ChatColumn>
      <header className="flex min-h-11 items-center gap-2.5 py-1.5">
        <h1 className="min-w-0 truncate text-workspace-title text-strong">{session.title}</h1>
        <span data-testid="chat-state" className="flex shrink-0">
          {status === "reconnecting" ? (
            <span className="text-2xs text-muted-foreground">Reconnecting…</span>
          ) : (
            <SessionStateTag session={session} />
          )}
        </span>
      </header>
    </ChatColumn>
  );
}

/** A chat before its first message: the composer that starts it. */
export function NewChatPage({ checkout }: { checkout: Checkout }) {
  const { projectId, workspaceId } = checkout;
  const project = useProjects()?.find((candidate) => candidate.id === projectId);
  const workspace = useWorkspace(workspaceId ?? "");
  return (
    <div className="flex h-full min-h-0 flex-col justify-end">
      <TopBarEnd>
        <CodeButton checkout={checkout} />
      </TopBarEnd>
      <ChatColumn className="flex flex-col gap-1 pb-3">
        <h1 className="text-workspace-title text-strong">New chat</h1>
        <p className="text-row text-muted-foreground">
          Say what you want to know, or what should change.{" "}
          <span>
            {workspaceId
              ? `In ${workspace?.title ?? "this Workspace"}, on its Worktree.`
              : `In ${project?.name ?? "this Project"}'s own folder.`}
          </span>
        </p>
      </ChatColumn>
      {workspaceId ? (
        <NewWorkspaceChatComposer workspaceId={workspaceId} autoFocus />
      ) : (
        <ChatColumn className="pb-4">
          <NewChatComposer projectId={projectId} autoFocus />
        </ChatColumn>
      )}
    </div>
  );
}

/** Whether a Session is a chat of the checkout: its Workspace's, or its Project's own. */
function belongsTo(session: Session, { projectId, workspaceId }: Checkout): boolean {
  if (workspaceId) return session.workspaceId === workspaceId;
  return session.projectId === projectId && !session.workspaceId;
}
