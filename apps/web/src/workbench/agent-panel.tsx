// The right area's Agent panel: the threads of the place.
// - A Workspace: its Sessions, under the Workspace's own header (its actions
//   are in the Changes panel). `?thread=` opens one; without it, the
//   Workspace's current Session shows. "Threads" lists them all, "New thread"
//   starts another in the same Worktree.
// - A Project's main checkout: its Chats as threads. `?thread=` opens one;
//   with none open, the panel lists them, with the composer that starts a new
//   one. The Project's folder and Commands stay here until they get a home of
//   their own.

import { Button } from "@loom/ui/components/button";
import { toast } from "@loom/ui/components/sonner";
import type { Project, Session, Workspace } from "@loom/contract";
import { Link } from "@tanstack/react-router";
import { ChevronLeft, Link2, ListIcon, Plus } from "lucide-react";
import { useId, useState } from "react";
import { NewChatComposer, NewThreadComposer } from "../chats/composer.tsx";
import { SessionStateIcon, stateLabel } from "../chats/session-state.tsx";
import { useProjectChats, useSessions, useWorkspaceThreads } from "../chats/sessions-query.ts";
import { ThreadView } from "../chats/thread-view.tsx";
import { projectThreadsLink, threadLink } from "../chats/threads.ts";
import { useChatSession, useTranscriptStatus } from "../chats/transcript-store.ts";
import { ProjectCommandsForm } from "../projects/project-commands-form.tsx";
import { useProjects } from "../projects/projects-query.ts";
import { useWorkbenchPlace } from "./place.ts";
import { WorkspaceAgent } from "./workspace-agent.tsx";

export function AgentPanel() {
  const { projectId, workspaceId, threadId } = useWorkbenchPlace();
  if (workspaceId) {
    // Keyed, so moving to another Workspace starts from that Workspace's own state.
    return (
      <WorkspaceAgent
        key={workspaceId}
        workspaceId={workspaceId}
        thread={(sessionId, workspace) => (
          <WorkspaceThreads workspace={workspace} current={sessionId} threadId={threadId} />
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

/**
 * A Workspace's threads: the one `threadId` names, else its current one; or,
 * as the person asks, the list of them all, or a new one's composer. Either
 * closes once another thread opens.
 */
function WorkspaceThreads({
  workspace,
  current,
  threadId,
}: {
  workspace: Workspace;
  /** The Workspace's current Session. */
  current: string;
  threadId: string | null;
}) {
  const threads = useWorkspaceThreads(workspace.id);
  const shown = threadId && threads.some((thread) => thread.id === threadId) ? threadId : current;
  // The list or the composer, over the thread that was open when the person
  // asked: once another thread opens, it's gone for good.
  const [view, setView] = useState<{ kind: "list" | "new"; over: string } | null>(null);
  if (view && view.over !== shown) setView(null);
  const showing = view?.over === shown ? view.kind : "thread";
  const ids = useId();
  const checkout = workspace.worktree?.path ?? null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Not a <header>: the Workspace's own is the panel's one banner. */}
      <div className="flex min-h-10 shrink-0 items-center gap-1.5 border-b px-2">
        <Button
          variant="toggle"
          size="icon-sm"
          aria-label="Threads"
          aria-pressed={showing === "list"}
          onClick={() => setView(showing === "list" ? null : { kind: "list", over: shown })}
        >
          <ListIcon />
        </Button>
        {showing === "new" ? (
          <h2 className="min-w-0 flex-1 truncate text-row font-medium text-strong">New thread</h2>
        ) : showing === "list" ? (
          <h2 className="min-w-0 flex-1 truncate text-row font-medium text-strong">
            Threads <span className="font-normal text-muted-foreground">{threads.length}</span>
          </h2>
        ) : (
          <ShownThreadTitle sessionId={shown} />
        )}
        <Button
          variant="ghost"
          size="xs"
          disabled={showing === "new"}
          onClick={() => setView({ kind: "new", over: shown })}
        >
          <Plus />
          New thread
        </Button>
      </div>
      {showing === "list" ? (
        <ul
          id={`${ids}-threads`}
          aria-label="Threads"
          className="flex min-h-0 flex-1 flex-col overflow-auto p-2"
        >
          {threads.map((thread) => (
            <li
              key={thread.id}
              className="relative flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-accent hover:text-accent-foreground"
            >
              <SessionStateIcon session={thread} />
              <Link
                {...threadLink(thread)}
                aria-current={thread.id === shown ? "true" : undefined}
                onClick={() => setView(null)}
                // The whole row opens the thread.
                className="min-w-0 flex-1 truncate text-row outline-none after:absolute after:inset-0 after:rounded-md focus-visible:after:ring-2 focus-visible:after:ring-ring aria-[current]:font-medium aria-[current]:text-strong"
              >
                {thread.title}
              </Link>
              <span className="shrink-0 text-2xs text-muted-foreground">
                {thread.id === workspace.sessionId ? "Current · " : ""}
                {stateLabel(thread)}
              </span>
            </li>
          ))}
        </ul>
      ) : showing === "new" ? (
        <div className="flex min-h-0 flex-1 flex-col justify-end">
          <NewThreadComposer workspaceId={workspace.id} autoFocus />
        </div>
      ) : (
        <ThreadView key={shown} sessionId={shown} checkout={checkout} />
      )}
    </div>
  );
}

/** The shown thread's title and state, live. */
function ShownThreadTitle({ sessionId }: { sessionId: string }) {
  const session = useChatSession(sessionId);
  const status = useTranscriptStatus(sessionId);
  if (!session) return <span className="flex-1" />;
  return (
    <>
      <SessionStateIcon session={session} />
      <h2 className="min-w-0 flex-1 truncate text-row font-medium text-strong">{session.title}</h2>
      <span
        data-testid="chat-state"
        className="shrink-0 text-2xs whitespace-nowrap text-muted-foreground"
      >
        {status === "reconnecting" ? "Reconnecting…" : stateLabel(session)}
      </span>
    </>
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
export function ThreadList({
  project,
  chats,
  missing,
  focus,
  page = false,
}: {
  /** As a tab's page (the Overview): its title is the page's, set as one. */
  page?: boolean;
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
          <h1
            className={
              page ? "text-xl font-semibold text-strong" : "text-row font-semibold text-strong"
            }
          >
            {project.name}
          </h1>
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
        {/* A group, not a landmark: the wide workbench's Threads panel is the "Threads" region. */}
        <div role="group" aria-labelledby={`${ids}-threads`} className="flex flex-col gap-1">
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
        </div>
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
