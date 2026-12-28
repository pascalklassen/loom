// A Project's page: its folder, every one of its Chats with the composer that
// starts another, its Workspaces that are closed, and its Commands. Its open
// Workspaces and its code are in the sidebar.

import type { Project } from "@loom/contract";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { useId } from "react";
import { ChatRows } from "../chats/chat-rows.tsx";
import { NewChatComposer } from "../chats/composer.tsx";
import { useProjectChats, useSessions } from "../chats/sessions-query.ts";
import { CodeButton } from "../shell/code-button.tsx";
import { workspaceLink } from "../shell/links.ts";
import { Note } from "../shell/note.tsx";
import { Page } from "../shell/page.tsx";
import { TopBarEnd } from "../shell/top-bar.tsx";
import { allChatsHash } from "../shell/tree-nodes.tsx";
import { longAge, shortAge, useNow } from "../workspaces/workspace-age.ts";
import { orderWorkspaces } from "../workspaces/workspace-order.ts";
import { chatCount, workspaceDetail } from "../workspaces/workspace-summary.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { ProjectCommandsForm } from "./project-commands-form.tsx";
import { useProjects } from "./projects-query.ts";

export function ProjectPage({ projectId }: { projectId: string }) {
  const projects = useProjects();
  const project = projects?.find((candidate) => candidate.id === projectId);
  if (!projects) return <Note busy>Loading the Project…</Note>;
  if (!project) return <Note>This Project is no longer in Loom.</Note>;
  return (
    <Page title={project.name}>
      <TopBarEnd>
        <CodeButton checkout={{ projectId }} />
      </TopBarEnd>
      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-row">
        <dt className="text-muted-foreground">Folder</dt>
        <dd className="min-w-0 truncate font-mono">{project.path}</dd>
        <dt className="text-muted-foreground">Base branch</dt>
        <dd className="font-mono">{project.baseBranch}</dd>
      </dl>
      <Chats project={project} />
      <ClosedWorkspaces projectId={projectId} />
      <Commands project={project} />
    </Page>
  );
}

function Chats({ project }: { project: Project }) {
  const chats = useProjectChats(project.id);
  const label = useId();
  return (
    <section aria-labelledby={label} className="flex flex-col gap-2">
      <h2 id={label} className="text-section text-strong">
        {/* Where "All chats" in the sidebar scrolls to. */}
        <span id={allChatsHash}>Chats</span>
      </h2>
      <NewChatComposer projectId={project.id} />
      {chats.length === 0 ? (
        <p className="text-row text-muted-foreground">No chats yet. Write above to start one.</p>
      ) : (
        <div className="-mx-2">
          <ChatRows chats={chats} label="Chats" />
        </div>
      )}
    </section>
  );
}

/** Folded: the list only grows, and nothing in it needs the person. */
function ClosedWorkspaces({ projectId }: { projectId: string }) {
  const workspaces = useQuery(workspacesQuery).data ?? [];
  const sessions = useSessions() ?? [];
  const now = useNow();
  const { closed } = orderWorkspaces(
    workspaces.filter((workspace) => workspace.projectId === projectId),
  );
  if (closed.length === 0) return null;
  return (
    <details className="group/closed">
      <summary className="flex min-h-list-row w-fit list-none items-center gap-1 rounded-lg pr-2 text-row font-medium outline-none pointer-coarse:min-h-11 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <ChevronRight
          aria-hidden
          className="size-4 text-muted-foreground group-open/closed:rotate-90"
        />
        Closed Workspaces
        <span className="font-normal text-muted-foreground tabular-nums">{closed.length}</span>
      </summary>
      <ul aria-label="Closed Workspaces" className="-mx-2 flex flex-col">
        {closed.map((workspace) => (
          <li
            key={workspace.id}
            className="relative flex min-h-list-row items-center gap-3 rounded-lg px-2 py-1.5 pointer-coarse:min-h-11 hover:bg-accent hover:text-accent-foreground"
          >
            <Link
              {...workspaceLink(workspace)}
              className="min-w-0 flex-1 truncate text-row outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring"
            >
              {workspace.title}
            </Link>
            <span className="shrink-0 text-2xs text-muted-foreground">
              {workspaceDetail(workspace, undefined, chatCount(workspace, sessions))}
            </span>
            <time
              dateTime={new Date(workspace.updatedAt).toISOString()}
              title={longAge(workspace.updatedAt, now)}
              className="shrink-0 text-2xs text-muted-foreground tabular-nums"
            >
              {shortAge(workspace.updatedAt, now)}
            </time>
          </li>
        ))}
      </ul>
    </details>
  );
}

function Commands({ project }: { project: Project }) {
  const label = useId();
  return (
    <section aria-labelledby={label} className="flex flex-col gap-2">
      <h2 id={label} className="text-section text-strong">
        Commands
      </h2>
      <ProjectCommandsForm key={project.id} project={project} />
    </section>
  );
}
