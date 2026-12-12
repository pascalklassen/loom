// The right area's Agent panel (plan step 8.4, docs/decisions/
// sessions-and-transcripts.md): the threads of the place.
// - A Workspace: its Session's thread, live, under the Workspace's own header
//   (Check, Land, Close), which moves into the workbench with plan step 8.11.
// - A Project's main checkout: its Chats as threads. `?thread=` opens one;
//   with none open, the panel lists them, with the composer that starts a new
//   one. The Project's folder and Commands stay here until they get a home of
//   their own.

import { Button } from "@loom/ui/components/button";
import { toast } from "@loom/ui/components/sonner";
import type { Project, Session } from "@loom/contract";
import { Link } from "@tanstack/react-router";
import { ChevronLeft, Link2, Plus } from "lucide-react";
import { useId, useState } from "react";
import { NewChatComposer } from "../chats/composer.tsx";
import { SessionStateIcon, stateLabel } from "../chats/session-state.tsx";
import { useProjectChats, useSessions } from "../chats/sessions-query.ts";
import { ThreadView } from "../chats/thread-view.tsx";
import { projectThreadsLink, threadLink } from "../chats/threads.ts";
import { useChatSession, useTranscriptStatus } from "../chats/transcript-store.ts";
import { ProjectCommandsForm } from "../projects/project-commands-form.tsx";
import { useProjects } from "../projects/projects-query.ts";
import { WorkspaceView } from "../workspaces/workspace-view.tsx";
import { useWorkbenchPlace } from "./place.ts";

export function AgentPanel() {
  const { projectId, workspaceId, threadId } = useWorkbenchPlace();
  if (workspaceId) {
    // Keyed, so moving to another Workspace starts from that Workspace's own state.
    return (
      <WorkspaceView
        key={workspaceId}
        workspaceId={workspaceId}
        thread={(sessionId, workspace) => (
          <ThreadView sessionId={sessionId} checkout={workspace.worktree?.path ?? null} />
        )}
      />
    );
  }
  if (projectId)
    return <ProjectThreads key={projectId} projectId={projectId} threadId={threadId} />;
  return (
    <p className="p-4 text-row text-muted-foreground">
      Choose a Workspace or a Project in the workspace tree.
    </p>
  );
}

/** A Project's Chats: the one `threadId` names, else the list and a composer for a new one. */
function ProjectThreads({ projectId, threadId }: { projectId: string; threadId: string | null }) {
  const project = useProjects()?.find((candidate) => candidate.id === projectId);
  const loaded = useSessions() !== undefined;
  const chats = useProjectChats(projectId);
  // "New thread" was asked for: the list's composer takes the focus when it appears.
  const [composing, setComposing] = useState(false);
  if (!project) {
    return <p className="p-4 text-row text-muted-foreground">This Project is no longer in Loom.</p>;
  }
  const open = threadId ? chats.find((chat) => chat.id === threadId) : undefined;
  if (open) {
    return (
      <ThreadView
        key={open.id}
        sessionId={open.id}
        checkout={project.path}
        header={
          <ThreadHeader
            projectId={projectId}
            sessionId={open.id}
            onLeave={(newThread) => setComposing(newThread)}
          />
        }
      />
    );
  }
  if (threadId && !loaded) {
    return (
      <p aria-busy="true" className="p-4 text-row text-muted-foreground">
        Loading the thread…
      </p>
    );
  }
  return (
    <ThreadList project={project} chats={chats} missing={threadId !== null} focus={composing} />
  );
}

/** Above an open Chat: back to the Project's threads, its title and state, and New thread. */
function ThreadHeader({
  projectId,
  sessionId,
  onLeave,
}: {
  projectId: string;
  sessionId: string;
  /** Called as the person leaves the thread; true when for a new one. */
  onLeave: (newThread: boolean) => void;
}) {
  const session = useChatSession(sessionId);
  const status = useTranscriptStatus(sessionId);
  if (!session) return null;
  return (
    <header className="flex min-h-10 shrink-0 items-center gap-1.5 border-b px-2">
      <Button variant="ghost" size="icon-sm" asChild>
        <Link
          {...projectThreadsLink(projectId)}
          aria-label="All threads"
          onClick={() => onLeave(false)}
        >
          <ChevronLeft />
        </Link>
      </Button>
      <SessionStateIcon session={session} />
      <h1 className="min-w-0 flex-1 truncate text-row font-medium text-strong">{session.title}</h1>
      <span
        data-testid="chat-state"
        className="shrink-0 text-2xs whitespace-nowrap text-muted-foreground"
      >
        {status === "reconnecting" ? "Reconnecting…" : stateLabel(session)}
      </span>
      <Button variant="ghost" size="xs" asChild>
        <Link {...projectThreadsLink(projectId)} onClick={() => onLeave(true)}>
          <Plus />
          New thread
        </Link>
      </Button>
    </header>
  );
}

/** Copies this place's address; the toast says whether it worked. */
async function copyLink() {
  try {
    await navigator.clipboard.writeText(location.href);
    toast.success("Link copied");
  } catch {
    toast.error("Couldn't copy the link");
  }
}

/** A Project's main checkout with no thread open: its threads, its folder and Commands. */
function ThreadList({
  project,
  chats,
  missing,
  focus,
}: {
  project: Project;
  chats: Session[];
  /** The URL named a thread this Project doesn't have. */
  missing: boolean;
  focus: boolean;
}) {
  const ids = useId();
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-4">
        <div className="flex flex-col gap-2">
          <h1 className="text-row font-semibold text-strong">{project.name}</h1>
          <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-row">
            <dt className="text-muted-foreground">Folder</dt>
            <dd className="min-w-0 truncate font-mono">{project.path}</dd>
            <dt className="text-muted-foreground">Base branch</dt>
            <dd className="font-mono">{project.baseBranch}</dd>
          </dl>
          <div>
            <Button variant="outline" size="sm" onClick={() => void copyLink()}>
              <Link2 />
              Copy link
            </Button>
          </div>
        </div>
        {missing && (
          <p role="status" className="text-row text-muted-foreground">
            That thread isn't in this Project. It may have been removed.
          </p>
        )}
        <section aria-labelledby={`${ids}-threads`} className="flex flex-col gap-1">
          <h2 id={`${ids}-threads`} className="text-row font-semibold">
            Threads
          </h2>
          {chats.length === 0 ? (
            <p className="text-row text-muted-foreground">
              No threads yet. Write below to start one.
            </p>
          ) : (
            <ul aria-label="Threads" className="-mx-2 flex flex-col">
              {chats.map((chat) => (
                <li
                  key={chat.id}
                  className="relative flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-accent hover:text-accent-foreground"
                >
                  <SessionStateIcon session={chat} />
                  <Link
                    {...threadLink(chat)}
                    // The whole row opens the thread.
                    className="min-w-0 flex-1 truncate text-row outline-none after:absolute after:inset-0 after:rounded-md focus-visible:after:ring-2 focus-visible:after:ring-ring"
                  >
                    {chat.title}
                  </Link>
                  <span className="shrink-0 text-2xs text-muted-foreground">
                    {stateLabel(chat)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section aria-labelledby={`${ids}-commands`} className="flex flex-col gap-2">
          <h2 id={`${ids}-commands`} className="text-row font-semibold">
            Commands
          </h2>
          <ProjectCommandsForm key={project.id} project={project} />
        </section>
      </div>
      <div className="shrink-0 border-t px-3 pt-2 pb-3">
        <NewChatComposer projectId={project.id} autoFocus={focus} />
      </div>
    </div>
  );
}
