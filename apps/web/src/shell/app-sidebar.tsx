import { Link } from "@tanstack/react-router";
import { cn } from "@loom/ui/lib/class-names";
import { FolderGit2, Inbox, MessageSquare, Settings, Stethoscope } from "lucide-react";
import type { ReactNode } from "react";
import { useProjects } from "../projects/projects-query.ts";
import { workspaceStateFacts, type Project } from "@loom/contract";
import { SessionStateIcon } from "../chats/chat-view.tsx";
import { useNeedsYouCount, useProjectChats, useSessions } from "../chats/sessions-query.ts";
import { WorkspaceStateIcon } from "../workspaces/workspace-state.tsx";
import { useProjectWorkspaces } from "../workspaces/workspaces-query.ts";
import { ServerStatus } from "./server-status.tsx";

/** The places; `drawer` when it fills the phone's drawer rather than a column. */
export function AppSidebar({ drawer = false }: { drawer?: boolean }) {
  const projects = useProjects() ?? [];
  return (
    <nav
      aria-label="Places"
      className={cn(
        "flex flex-col bg-sidebar text-sidebar-foreground",
        drawer ? "min-h-0 flex-1" : "w-56 shrink-0 border-r border-sidebar-border",
      )}
    >
      <div className="px-4 pt-4 pb-3 text-row font-semibold">Loom</div>
      <div className="flex flex-1 flex-col gap-0.5 overflow-auto px-2">
        <SidebarLink to="/needs-you" icon={<Inbox />}>
          Needs you
          <NeedsYouCount />
        </SidebarLink>
        <SidebarLink to="/projects" icon={<FolderGit2 />} exact>
          Projects
        </SidebarLink>
        {projects.map((project) => (
          <div key={project.id} className="flex flex-col gap-0.5">
            <Link
              to="/projects/$projectId"
              params={{ projectId: project.id }}
              activeOptions={{ exact: true }}
              className={`${linkClasses} pl-8`}
            >
              {project.name}
            </Link>
            <ProjectWorkspaces project={project} />
            <ProjectChats project={project} />
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-2 border-t border-sidebar-border p-2">
        <SidebarLink to="/doctor" icon={<Stethoscope />}>
          Doctor
        </SidebarLink>
        <SidebarLink to="/settings" icon={<Settings />}>
          Settings
        </SidebarLink>
        <ServerStatus />
      </div>
    </nav>
  );
}

/** A Project's workspaces that haven't ended, newest first. */
function ProjectWorkspaces({ project }: { project: Project }) {
  const workspaces = useProjectWorkspaces(project.id).filter(
    (workspace) => !workspaceStateFacts[workspace.state].ended,
  );
  const sessions = useSessions();
  return workspaces.map((workspace) => (
    <Link
      key={workspace.id}
      to="/projects/$projectId/workspaces/$workspaceId"
      params={{ projectId: project.id, workspaceId: workspace.id }}
      className={`${linkClasses} pl-8 text-muted-foreground`}
    >
      <WorkspaceStateIcon
        workspace={workspace}
        session={sessions?.find((session) => session.id === workspace.sessionId)}
      />
      <span className="truncate">{workspace.title}</span>
    </Link>
  ));
}

/** A Project's Chats under it, newest first. */
function ProjectChats({ project }: { project: Project }) {
  const chats = useProjectChats(project.id);
  return chats.map((chat) => (
    <Link
      key={chat.id}
      to="/projects/$projectId/chats/$chatId"
      params={{ projectId: project.id, chatId: chat.id }}
      className={`${linkClasses} pl-8 text-muted-foreground`}
    >
      {chat.state === "idle" ? <MessageSquare /> : <SessionStateIcon session={chat} />}
      <span className="truncate">{chat.title}</span>
    </Link>
  ));
}

const linkClasses =
  "flex h-8 items-center gap-2 rounded-md px-2 text-row outline-none hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring data-[status=active]:bg-sidebar-accent data-[status=active]:font-medium data-[status=active]:text-sidebar-accent-foreground [&_svg]:size-4 [&_svg]:shrink-0";

function SidebarLink({
  to,
  icon,
  exact = false,
  children,
}: {
  to: "/needs-you" | "/projects" | "/doctor" | "/settings";
  icon: ReactNode;
  exact?: boolean;
  children: ReactNode;
}) {
  return (
    <Link to={to} activeOptions={{ exact }} className={linkClasses}>
      {icon}
      {children}
    </Link>
  );
}

/** How many Sessions wait on the person, as a chip; nothing when none do. */
export function NeedsYouCount() {
  const count = useNeedsYouCount();
  if (count === 0) return null;
  return (
    <>
      <span
        aria-hidden
        className="ml-auto min-w-5 rounded-full bg-primary px-1.5 text-center text-2xs font-medium text-primary-foreground"
      >
        {count}
      </span>
      <span className="sr-only">({count} waiting)</span>
    </>
  );
}
