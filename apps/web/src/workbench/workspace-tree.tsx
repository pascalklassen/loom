// The workspace tree: the Projects, each with its mark, and under each its
// Workspaces as two-line cards along a quiet guide line, with the closed ones
// folded away in a Closed group. The person arranges both by dragging, by the
// menus' Move up and Move down, or with Alt+↑ ↓; the order is kept on the
// server (docs/adr/0001-workspace-tree.md). Selecting one is a navigation, so
// Back returns to the one before. A new Workspace starts here, with its first
// message.

import { workspaceSession, type Project, type Session, type Workspace } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@loom/ui/components/dialog";
import { DropdownMenu, DropdownMenuTrigger } from "@loom/ui/components/dropdown-menu";
import { cn } from "@loom/ui/lib/class-names";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useRouter } from "@tanstack/react-router";
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Ellipsis,
  FolderPlus,
  Plus,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, type DragEvent, type ReactNode } from "react";
import { NewWorkspaceComposer } from "../chats/composer.tsx";
import { useSessions } from "../chats/sessions-query.ts";
import { AddProjectForm } from "../projects/add-project-form.tsx";
import { ProjectMark } from "../projects/project-mark.tsx";
import { useProjects } from "../projects/projects-query.ts";
import { useRemoveProject } from "../projects/use-remove-project.ts";
import { useSaveSettings, useSettings } from "../settings/settings-query.ts";
import { useNow } from "../workspaces/workspace-age.ts";
import { moveId, orderWorkspaces, placeId } from "../workspaces/workspace-order.ts";
import { threadCount } from "../workspaces/workspace-summary.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { openTab } from "./open-tab.ts";
import { onTreeKeyDown } from "./tree-keys.ts";
import { TreeContextMenu, TreeDropdownItems, type TreeMenuItem } from "./tree-menu.tsx";
import { useTreeStore, type TreeDrag } from "./tree-store.ts";
import { useTouchScreen } from "./use-wide-screen.ts";
import { ClosedWorkspaceRow, WorkspaceCard, workspaceKey } from "./workspace-card.tsx";

/** A drag inside the tree carries this type, so no other drop target takes it. */
export const loomTreeType = "application/x-loom-tree";

const projectKey = (id: string) => `p:${id}`;
const closedKey = (id: string) => `c:${id}`;

export function WorkspaceTree() {
  const projects = useProjects();
  const workspaces = useQuery(workspacesQuery).data;
  const settings = useSettings();
  const save = useSaveSettings();
  // In the store, so the palette's "Add a Project" and "New workspace" open them too.
  const adding = useTreeStore((state) => state.adding);
  const setAdding = useTreeStore((state) => state.setAdding);
  const startingInId = useTreeStore((state) => state.startingIn);
  const setStartingIn = useTreeStore((state) => state.setStartingIn);
  const folded = useTreeStore((state) => state.folded);
  const setFolded = useTreeStore((state) => state.setFolded);
  const startingIn = projects?.find((project) => project.id === startingInId) ?? null;
  // Its dialogs go with it: a tree shown again later starts with them closed.
  useEffect(() => () => useTreeStore.setState({ adding: false, startingIn: null }), []);
  const navigate = useNavigate();
  const list = useRef<HTMLDivElement>(null);
  const current = useTreeStore((state) => state.current);

  // One Tab stop: when no item holds it (none yet, or it went), the first takes it.
  useLayoutEffect(() => {
    const items = list.current?.querySelectorAll<HTMLElement>("[data-tree-item]");
    if (!items?.length) return;
    const keys = [...items].map((item) => item.dataset["treeItem"]);
    if (current === null || !keys.includes(current)) {
      useTreeStore.getState().setCurrent(keys[0]!);
    }
  });

  const byProject = (projectId: string) =>
    orderWorkspaces(
      (workspaces ?? []).filter((workspace) => workspace.projectId === projectId),
      settings?.workspaceOrder[projectId],
    );

  const saveWorkspaceOrder = (projectId: string, ids: string[]) =>
    save({ workspaceOrder: { ...settings?.workspaceOrder, [projectId]: ids } });
  const projectIds = projects?.map((project) => project.id) ?? [];

  const move = (
    item: { kind: "project" | "workspace"; id: string; projectId: string },
    by: -1 | 1,
  ) => {
    if (item.kind === "project") {
      save({ projectOrder: moveId(projectIds, item.id, by) });
      return;
    }
    const ids = byProject(item.projectId).live.map((workspace) => workspace.id);
    saveWorkspaceOrder(item.projectId, moveId(ids, item.id, by));
  };

  const drop = (dragging: TreeDrag, target: string, edge: "before" | "after") => {
    if (dragging.kind === "project") {
      save({ projectOrder: placeId(projectIds, dragging.id, target, edge) });
      return;
    }
    const ids = byProject(dragging.projectId).live.map((workspace) => workspace.id);
    saveWorkspaceOrder(dragging.projectId, placeId(ids, dragging.id, target, edge));
  };

  const withWorkspaces = projects?.filter((project) =>
    (workspaces ?? []).some((workspace) => workspace.projectId === project.id),
  );
  const allFolded =
    withWorkspaces !== undefined &&
    withWorkspaces.length > 0 &&
    withWorkspaces.every((project) => folded.includes(project.id));

  return (
    <nav
      aria-label="Workspaces"
      className="flex h-full min-h-0 flex-col bg-sidebar text-sidebar-foreground"
    >
      <div className="group/header flex h-9 shrink-0 items-center gap-1 pr-2 pl-3">
        <h2 className="flex-1 text-xs font-semibold text-muted-foreground">Projects</h2>
        {withWorkspaces && withWorkspaces.length > 0 && (
          <Reveal group="header">
            <Button
              variant="ghost"
              size="icon-xs-thumb"
              aria-label={allFolded ? "Expand all" : "Collapse all"}
              onClick={() =>
                setFolded(allFolded ? [] : withWorkspaces.map((project) => project.id))
              }
            >
              {allFolded ? <ChevronsUpDown /> : <ChevronsDownUp />}
            </Button>
          </Reveal>
        )}
        <Button
          variant="ghost"
          size="icon-xs-thumb"
          aria-label="Add a Project"
          onClick={() => setAdding(true)}
        >
          <FolderPlus />
        </Button>
      </div>
      <div
        ref={list}
        className="min-h-0 flex-1 overflow-auto px-2 pb-2"
        onKeyDown={(event) =>
          onTreeKeyDown(event, {
            isFolded: (projectId) => folded.includes(projectId),
            setFolded: (projectId, fold) =>
              setFolded(fold ? [...folded, projectId] : folded.filter((id) => id !== projectId)),
            move,
          })
        }
        onFocus={(event) => {
          const key = (event.target as HTMLElement).dataset["treeItem"];
          if (key && key !== current) useTreeStore.getState().setCurrent(key);
        }}
      >
        {projects === undefined ? (
          <p aria-busy="true" className="px-2 text-row text-muted-foreground">
            Loading Projects…
          </p>
        ) : projects.length === 0 ? (
          <NoProjects onAdd={() => setAdding(true)} />
        ) : (
          <ul className="flex flex-col gap-1">
            {projects.map((project, index) => (
              <ProjectNode
                key={project.id}
                project={project}
                {...byProject(project.id)}
                first={index === 0}
                last={index === projects.length - 1}
                current={current}
                move={move}
                drop={drop}
              />
            ))}
          </ul>
        )}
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
            <DialogTitle>New Workspace in {startingIn?.name}</DialogTitle>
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

/** Shows its buttons only while the pointer or focus is on the row, or a menu of theirs is open; always on touch. */
function Reveal({ group, children }: { group: "header" | "project"; children: ReactNode }) {
  return (
    <span
      className={cn(
        "flex shrink-0 items-center opacity-0 transition-opacity has-data-[state=open]:opacity-100 pointer-coarse:opacity-100",
        group === "header"
          ? "group-focus-within/header:opacity-100 group-hover/header:opacity-100"
          : "group-focus-within/project:opacity-100 group-hover/project:opacity-100",
      )}
    >
      {children}
    </span>
  );
}

/** Where on `element` the pointer is: its top half drops before it, its bottom half after. */
function edgeOf(event: DragEvent<HTMLElement>): "before" | "after" {
  const rect = event.currentTarget.getBoundingClientRect();
  return event.clientY < rect.top + rect.height / 2 ? "before" : "after";
}

/** The drag handlers that make an item a drag source and a drop target for its own kind. */
function useDragItem(
  item: TreeDrag,
  drop: (dragging: TreeDrag, target: string, edge: "before" | "after") => void,
) {
  const touch = useTouchScreen();
  const dragging = useTreeStore((state) => state.dragging);
  const dropAt = useTreeStore((state) => state.dropAt);
  const { setDrag, setDropAt } = useTreeStore.getState();
  const sameKind =
    dragging !== null &&
    dragging.kind === item.kind &&
    dragging.id !== item.id &&
    (dragging.kind === "project" ||
      (item.kind === "workspace" && dragging.projectId === item.projectId));
  return {
    indicator: dropAt?.id === item.id && sameKind ? dropAt.edge : null,
    /** On what the person grabs. */
    source: {
      draggable: !touch,
      onDragStart: (event: DragEvent<HTMLElement>) => {
        event.stopPropagation();
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData(loomTreeType, item.id);
        setDrag(item);
      },
      onDragEnd: () => setDrag(null),
    },
    /** On what it is dropped on: the item's whole row. */
    target: {
      onDragOver: (event: DragEvent<HTMLElement>) => {
        if (!sameKind) return;
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = "move";
        const edge = edgeOf(event);
        if (dropAt?.id !== item.id || dropAt.edge !== edge) setDropAt({ id: item.id, edge });
      },
      onDrop: (event: DragEvent<HTMLElement>) => {
        if (!sameKind || !dragging) return;
        event.preventDefault();
        event.stopPropagation();
        drop(dragging, item.id, edgeOf(event));
        setDrag(null);
      },
    },
  };
}

/** Shows where a drop would land: a line just above or below the item. */
function DropLine({ edge }: { edge: "before" | "after" | null }) {
  if (!edge) return null;
  return (
    <span
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-x-1 z-20 h-0.5 rounded-full bg-ring",
        edge === "before" ? "-top-[3px]" : "-bottom-[3px]",
      )}
    />
  );
}

/** The guide line sits under the centre of the Project's mark. */
const guide = "pointer-events-none absolute top-0 bottom-3 left-[15.5px] w-px bg-sidebar-border";

function ProjectNode({
  project,
  live,
  closed,
  first,
  last,
  current,
  move,
  drop,
}: {
  project: Project;
  live: Workspace[];
  closed: Workspace[];
  first: boolean;
  last: boolean;
  current: string | null;
  move: (
    item: { kind: "project" | "workspace"; id: string; projectId: string },
    by: -1 | 1,
  ) => void;
  drop: (dragging: TreeDrag, target: string, edge: "before" | "after") => void;
}) {
  const sessions = useSessions() ?? [];
  const now = useNow();
  const router = useRouter();
  const folded = useTreeStore((state) => state.folded.includes(project.id));
  const toggle = useTreeStore((state) => state.toggle);
  const closedOpen = useTreeStore((state) => state.closedOpen.includes(project.id));
  const toggleClosed = useTreeStore((state) => state.toggleClosed);
  const setStartingIn = useTreeStore((state) => state.setStartingIn);
  const { remove } = useRemoveProject(project);
  const dragProject = useDragItem({ kind: "project", id: project.id }, drop);
  const hasList = live.length > 0 || closed.length > 0;
  const listId = `workspaces-of-${project.id}`;
  const tabbable = (key: string) => current === key;

  const items: TreeMenuItem[] = [
    { label: "New Workspace", run: () => setStartingIn(project.id) },
    {
      label: "Move up",
      run: () => move({ kind: "project", id: project.id, projectId: project.id }, -1),
      withheld: first ? "It's at the top." : null,
      separated: true,
    },
    {
      label: "Move down",
      run: () => move({ kind: "project", id: project.id, projectId: project.id }, 1),
      withheld: last ? "It's at the bottom." : null,
    },
    { label: "Project settings", run: () => openTab(router, "settings"), separated: true },
    { label: "Remove Project", run: remove, destructive: true, separated: true },
  ];

  return (
    <li className="relative flex flex-col" {...dragProject.target}>
      <DropLine edge={dragProject.indicator} />
      <div
        {...dragProject.source}
        className="group/project sticky top-0 z-10 flex h-8 items-center gap-1 bg-sidebar pr-0.5 pointer-coarse:h-11"
      >
        <TreeContextMenu items={items} label={`${project.name} actions`}>
          <Link
            to="/projects/$projectId"
            params={{ projectId: project.id }}
            activeOptions={{ exact: true, includeSearch: false }}
            draggable={false}
            tabIndex={tabbable(projectKey(project.id)) ? 0 : -1}
            data-tree-item={projectKey(project.id)}
            data-tree-project={project.id}
            data-tree-kind="project"
            aria-expanded={hasList ? !folded : undefined}
            aria-controls={hasList ? listId : undefined}
            className="flex h-7 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-row font-semibold text-strong outline-none pointer-coarse:h-11 hover:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-sidebar-ring data-[status=active]:bg-sidebar-accent"
          >
            <ProjectMark project={project} />
            <span className="truncate">{project.name}</span>
          </Link>
        </TreeContextMenu>
        <Reveal group="project">
          {hasList && (
            <Button
              variant="ghost"
              size="icon-xs-thumb"
              tabIndex={-1}
              aria-label={`${folded ? "Show" : "Hide"} ${project.name}'s Workspaces`}
              aria-expanded={!folded}
              aria-controls={listId}
              onClick={() => toggle(project.id)}
            >
              {folded ? <ChevronRight /> : <ChevronDown />}
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs-thumb"
                tabIndex={-1}
                aria-label={`${project.name} actions`}
              >
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
            <TreeDropdownItems items={items} />
          </DropdownMenu>
          <Button
            variant="ghost"
            size="icon-xs-thumb"
            tabIndex={-1}
            aria-label={`New Workspace in ${project.name}`}
            onClick={() => setStartingIn(project.id)}
          >
            <Plus />
          </Button>
        </Reveal>
      </div>
      {hasList && (
        <div id={listId} hidden={folded} className="relative flex flex-col gap-0.5 pb-2 pl-6">
          <span aria-hidden className={guide} />
          {live.length > 0 && (
            <ul aria-label={`${project.name}'s Workspaces`} className="flex flex-col gap-0.5">
              {live.map((workspace, index) => (
                <WorkspaceItem
                  key={workspace.id}
                  workspace={workspace}
                  sessions={sessions}
                  now={now}
                  tabbable={tabbable(workspaceKey(workspace.id))}
                  move={{
                    up:
                      index > 0
                        ? () =>
                            move({ kind: "workspace", id: workspace.id, projectId: project.id }, -1)
                        : undefined,
                    down:
                      index < live.length - 1
                        ? () =>
                            move({ kind: "workspace", id: workspace.id, projectId: project.id }, 1)
                        : undefined,
                  }}
                  drop={drop}
                />
              ))}
            </ul>
          )}
          {closed.length > 0 && (
            <div className="flex flex-col gap-0.5">
              <button
                type="button"
                aria-expanded={closedOpen}
                tabIndex={tabbable(closedKey(project.id)) ? 0 : -1}
                data-tree-item={closedKey(project.id)}
                data-tree-project={project.id}
                data-tree-kind="closed-group"
                onClick={() => toggleClosed(project.id)}
                className="flex h-6 items-center gap-1 rounded-md px-2 text-2xs text-muted-foreground outline-none pointer-coarse:h-11 hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
              >
                {closedOpen ? (
                  <ChevronDown aria-hidden className="size-3" />
                ) : (
                  <ChevronRight aria-hidden className="size-3" />
                )}
                Closed · {closed.length}
              </button>
              {closedOpen && (
                <ul
                  aria-label={`${project.name}'s closed Workspaces`}
                  className="flex flex-col gap-0.5"
                >
                  {closed.map((workspace) => (
                    <li key={workspace.id}>
                      <ClosedWorkspaceRow
                        workspace={workspace}
                        threads={threadCount(workspace, sessions)}
                        now={now}
                        tabbable={tabbable(workspaceKey(workspace.id))}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function WorkspaceItem({
  workspace,
  sessions,
  now,
  tabbable,
  move,
  drop,
}: {
  workspace: Workspace;
  sessions: readonly Session[];
  now: number;
  tabbable: boolean;
  move: { up?: () => void; down?: () => void };
  drop: (dragging: TreeDrag, target: string, edge: "before" | "after") => void;
}) {
  const dragWorkspace = useDragItem(
    { kind: "workspace", id: workspace.id, projectId: workspace.projectId },
    drop,
  );
  return (
    <li className="relative" {...dragWorkspace.source} {...dragWorkspace.target}>
      <DropLine edge={dragWorkspace.indicator} />
      <WorkspaceCard
        workspace={workspace}
        session={workspaceSession(workspace, sessions)}
        threads={threadCount(workspace, sessions)}
        now={now}
        tabbable={tabbable}
        move={move}
      />
    </li>
  );
}
