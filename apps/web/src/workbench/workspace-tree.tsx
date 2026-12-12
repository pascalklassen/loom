// The workspace tree (Relay): the Projects, each with its Workspaces and how
// many there are, and each Workspace's state. Selecting one is a navigation, so
// Back returns to the one before. A new Workspace starts here, with its first
// message.

import { workspaceSession, workspaceStateFacts, type Project } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@loom/ui/components/dialog";
import { cn } from "@loom/ui/lib/class-names";
import { Link, useNavigate, useRouter } from "@tanstack/react-router";
import { ChevronDown, ChevronRight, FolderPlus, Plus } from "lucide-react";
import { useEffect } from "react";
import { NewWorkspaceComposer } from "../chats/composer.tsx";
import { useSessions } from "../chats/sessions-query.ts";
import { AddProjectForm } from "../projects/add-project-form.tsx";
import { useProjects } from "../projects/projects-query.ts";
import { useSettings } from "../settings/settings-query.ts";
import { WorkspaceStateIcon } from "../workspaces/workspace-state.tsx";
import { useProjectWorkspaces } from "../workspaces/workspaces-query.ts";
import { openTab } from "./open-tab.ts";
import { useTreeStore } from "./tree-store.ts";

export function WorkspaceTree() {
  const projects = useProjects();
  // In the store, so the palette's "Add a Project" and "New workspace" open them too.
  const adding = useTreeStore((state) => state.adding);
  const setAdding = useTreeStore((state) => state.setAdding);
  const startingInId = useTreeStore((state) => state.startingIn);
  const setStartingIn = useTreeStore((state) => state.setStartingIn);
  const startingIn = projects?.find((project) => project.id === startingInId) ?? null;
  // Its dialogs go with it: a tree shown again later starts with them closed.
  useEffect(() => () => useTreeStore.setState({ adding: false, startingIn: null }), []);
  const navigate = useNavigate();
  const router = useRouter();

  return (
    <nav
      aria-label="Workspaces"
      className="flex h-full min-h-0 flex-col bg-sidebar text-sidebar-foreground"
    >
      <div className="flex h-10 shrink-0 items-center gap-1 pr-2 pl-4">
        <h2 className="flex-1 text-2xs font-semibold tracking-wide text-muted-foreground uppercase">
          Workspaces
        </h2>
        <Button
          variant="ghost"
          size="icon-xs-thumb"
          aria-label="Add a Project"
          onClick={() => setAdding(true)}
        >
          <FolderPlus />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-2 pb-2">
        {projects === undefined ? (
          <p aria-busy="true" className="px-2 text-row text-muted-foreground">
            Loading Projects…
          </p>
        ) : projects.length === 0 ? (
          <NoProjects onAdd={() => setAdding(true)} />
        ) : (
          <ul className="flex flex-col gap-0.5">
            {projects.map((project) => (
              <ProjectNode
                key={project.id}
                project={project}
                onStart={(started) => setStartingIn(started.id)}
              />
            ))}
          </ul>
        )}
      </div>
      <div className="shrink-0 border-t border-sidebar-border px-4 py-2">
        {/* The Projects are listed, reordered and removed in the Settings tab. */}
        <button
          type="button"
          onClick={() => openTab(router, "settings")}
          className="rounded-sm text-2xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
        >
          Manage Projects
        </button>
      </div>

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add a Project</DialogTitle>
            <DialogDescription>
              A Project is a git repository Loom works in. Its files stay where they are.
            </DialogDescription>
          </DialogHeader>
          <AddProjectForm
            onAdded={(project) => {
              setAdding(false);
              void navigate({ to: "/projects/$projectId", params: { projectId: project.id } });
            }}
          />
        </DialogContent>
      </Dialog>

      <Dialog open={startingIn !== null} onOpenChange={(open) => open || setStartingIn(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New workspace in {startingIn?.name}</DialogTitle>
            <DialogDescription>
              It gets its own Worktree and branch; the agent starts on your first message.
            </DialogDescription>
          </DialogHeader>
          {startingIn && (
            <NewWorkspaceComposer projectId={startingIn.id} onStarted={() => setStartingIn(null)} />
          )}
        </DialogContent>
      </Dialog>
    </nav>
  );
}

function NoProjects({ onAdd }: { onAdd: () => void }) {
  const router = useRouter();
  const firstRun = useSettings()?.firstRunDone === false;
  return (
    <div className="flex flex-col items-start gap-3 px-2 py-2">
      <p className="text-row text-muted-foreground">
        No Projects yet. Add a git repository to start a Workspace in it.
      </p>
      <Button variant="outline" size="sm" onClick={onAdd}>
        <FolderPlus />
        Add a Project
      </Button>
      {firstRun && (
        <Button variant="link" size="sm" onClick={() => openTab(router, "doctor")}>
          Before you start: check this machine
        </Button>
      )}
    </div>
  );
}

const rowClasses =
  "flex h-7 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-row pointer-coarse:h-11 outline-none hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring data-[status=active]:bg-sidebar-accent data-[status=active]:font-medium data-[status=active]:text-sidebar-accent-foreground";

/** A Project, with the Workspaces that haven't ended, newest first. */
function ProjectNode({
  project,
  onStart,
}: {
  project: Project;
  onStart: (project: Project) => void;
}) {
  const workspaces = useProjectWorkspaces(project.id).filter(
    (workspace) => !workspaceStateFacts[workspace.state].ended,
  );
  const sessions = useSessions();
  const folded = useTreeStore((state) => state.folded.includes(project.id));
  const toggle = useTreeStore((state) => state.toggle);
  const listId = `workspaces-of-${project.id}`;

  return (
    <li className="flex flex-col gap-0.5">
      <div className="group/project flex items-center">
        <Button
          variant="ghost"
          size="icon-xs-thumb"
          aria-label={`${folded ? "Show" : "Hide"} ${project.name}'s Workspaces`}
          aria-expanded={!folded}
          aria-controls={workspaces.length > 0 ? listId : undefined}
          onClick={() => toggle(project.id)}
        >
          {folded ? <ChevronRight /> : <ChevronDown />}
        </Button>
        <Link
          to="/projects/$projectId"
          params={{ projectId: project.id }}
          activeOptions={{ exact: true, includeSearch: false }}
          className={cn(rowClasses, "font-medium text-strong")}
        >
          <span className="min-w-0 flex-1 truncate">{project.name}</span>
          {/* Not muted: on the selected row, muted text misses AA in light. */}
          <span aria-hidden className="text-2xs">
            {workspaces.length}
          </span>
          <span className="sr-only">
            , {workspaces.length} {workspaces.length === 1 ? "Workspace" : "Workspaces"}
          </span>
        </Link>
        <Button
          variant="ghost"
          size="icon-xs-thumb"
          aria-label={`New workspace in ${project.name}`}
          onClick={() => onStart(project)}
        >
          <Plus />
        </Button>
      </div>
      {workspaces.length > 0 && (
        <ul
          id={listId}
          hidden={folded}
          aria-label={`${project.name}'s Workspaces`}
          className="flex flex-col gap-0.5"
        >
          {workspaces.map((workspace) => {
            // The working thread, if any, else the current one.
            const session = sessions && workspaceSession(workspace, sessions);
            return (
              <li key={workspace.id} className="flex pl-6">
                <Link
                  to="/projects/$projectId/workspaces/$workspaceId"
                  params={{ projectId: project.id, workspaceId: workspace.id }}
                  activeOptions={{ exact: true, includeSearch: false }}
                  className={cn(rowClasses, "text-foreground")}
                >
                  <WorkspaceStateIcon workspace={workspace} session={session} />
                  <span className="min-w-0 flex-1 truncate">{workspace.title}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}
