// A Workspace in the workspace tree: a soft card of two lines, the title with
// its status at the right edge, then the state in words, its threads and its
// Check. It has no buttons of its own; its actions are in its right-click menu.

import { toast } from "@loom/ui/components/sonner";
import { cn } from "@loom/ui/lib/class-names";
import { workspaceActions, type Session, type Workspace } from "@loom/contract";
import { Link, useRouter } from "@tanstack/react-router";
import { LoaderCircle } from "lucide-react";
import { withheldWords } from "../workspaces/withheld.ts";
import { longAge, shortAge } from "../workspaces/workspace-age.ts";
import { useWorkspaceCommands } from "../workspaces/workspace-commands.ts";
import {
  workspaceDetail,
  workspaceStatus,
  type WorkspaceStatus,
} from "../workspaces/workspace-summary.ts";
import { openPanelHere } from "./open-tab.ts";
import { TreeContextMenu, type TreeMenuItem } from "./tree-menu.tsx";

/** The roving focus's key for a Workspace's row. */
export const workspaceKey = (id: string) => `w:${id}`;

const cardClasses =
  "flex min-w-0 flex-col gap-0.5 rounded-lg px-2 py-1.5 outline-none pointer-coarse:py-2.5 hover:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-sidebar-ring data-[status=active]:bg-sidebar-accent data-[status=active]:text-sidebar-accent-foreground";

export function WorkspaceCard({
  workspace,
  session,
  threads,
  now,
  tabbable,
  move,
}: {
  workspace: Workspace;
  /** The Session it shows (`workspaceSession`), once the client knows it. */
  session: Session | undefined;
  threads: number;
  now: number;
  tabbable: boolean;
  /** Moves it a place up or down; absent where it can't go. */
  move: { up?: () => void; down?: () => void };
}) {
  const items = useCardMenu(workspace, session, move);
  return (
    <TreeContextMenu items={items} label={`${workspace.title} actions`}>
      <Link
        to="/projects/$projectId/workspaces/$workspaceId"
        params={{ projectId: workspace.projectId, workspaceId: workspace.id }}
        activeOptions={{ exact: true, includeSearch: false }}
        title={workspace.title}
        draggable={false}
        tabIndex={tabbable ? 0 : -1}
        data-tree-item={workspaceKey(workspace.id)}
        data-tree-project={workspace.projectId}
        data-tree-kind="workspace"
        className={cardClasses}
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-row">{workspace.title}</span>
          <StatusEnd status={workspaceStatus(workspace, session)} now={now} />
        </span>
        <span className="truncate text-2xs text-muted-foreground">
          {workspaceDetail(workspace, session, threads)}
        </span>
      </Link>
    </TreeContextMenu>
  );
}

/** A closed Workspace in its Project's Closed group: muted, with how it ended. */
export function ClosedWorkspaceRow({
  workspace,
  threads,
  now,
  tabbable,
}: {
  workspace: Workspace;
  threads: number;
  now: number;
  tabbable: boolean;
}) {
  return (
    <Link
      to="/projects/$projectId/workspaces/$workspaceId"
      params={{ projectId: workspace.projectId, workspaceId: workspace.id }}
      activeOptions={{ exact: true, includeSearch: false }}
      title={workspace.title}
      draggable={false}
      tabIndex={tabbable ? 0 : -1}
      data-tree-item={workspaceKey(workspace.id)}
      data-tree-project={workspace.projectId}
      data-tree-kind="closed"
      className={cn(cardClasses, "text-muted-foreground")}
    >
      <span className="flex min-w-0 items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-row">{workspace.title}</span>
        {/* How it ended is line 2's; beside the title, only when. */}
        <StatusEnd status={{ kind: "age", at: workspace.updatedAt }} now={now} />
      </span>
      <span className="truncate text-2xs">{workspaceDetail(workspace, undefined, threads)}</span>
    </Link>
  );
}

function StatusEnd({ status, now }: { status: WorkspaceStatus; now: number }) {
  switch (status.kind) {
    case "pill":
      return (
        <span
          className={cn(
            "inline-flex h-4 shrink-0 items-center rounded-[5px] border px-1.5 text-2xs leading-none font-semibold",
            status.tone === "mark"
              ? "border-link/50 text-link"
              : "border-destructive/50 text-destructive",
          )}
        >
          {status.text}
        </span>
      );
    case "spinner":
      return (
        <LoaderCircle
          role="img"
          aria-label={status.label}
          className="size-3.5 shrink-0 animate-spin text-muted-foreground"
        />
      );
    case "age":
      return (
        <time
          dateTime={new Date(status.at).toISOString()}
          title={longAge(status.at, now)}
          className="shrink-0 text-2xs text-muted-foreground tabular-nums"
        >
          {shortAge(status.at, now)}
        </time>
      );
  }
}

function useCardMenu(
  workspace: Workspace,
  session: Session | undefined,
  move: { up?: () => void; down?: () => void },
): TreeMenuItem[] {
  const router = useRouter();
  const can = workspaceActions(workspace, session);
  /** Land and Close live in the Changes panel, with their dialogs: go there, and ask. */
  const ask = async (asking: "land" | "close") => {
    await router.navigate({
      to: "/projects/$projectId/workspaces/$workspaceId",
      params: { projectId: workspace.projectId, workspaceId: workspace.id },
    });
    openPanelHere(router, "changes");
    const commands = useWorkspaceCommands.getState();
    if (asking === "land") commands.setLanding(workspace.id);
    else commands.setClosing(workspace.id);
  };
  const branch = workspace.worktree?.branch;
  const path = workspace.worktree?.path;
  return [
    { label: "Move up", run: () => move.up?.(), withheld: move.up ? null : "It's at the top." },
    {
      label: "Move down",
      run: () => move.down?.(),
      withheld: move.down ? null : "It's at the bottom.",
    },
    {
      label: "Copy branch name",
      run: () => branch && copy(branch, "Branch name"),
      withheld: branch ? null : "The Worktree isn't made yet.",
      separated: true,
    },
    {
      label: "Copy Worktree path",
      run: () => path && copy(path, "Worktree path"),
      withheld: path ? null : "The Worktree isn't made yet.",
    },
    {
      label: "Land…",
      run: () => void ask("land"),
      withheld: can.land.allowed ? null : withheldWords("Landing", can.land.reason),
      separated: true,
    },
    {
      label: "Close",
      run: () => void ask("close"),
      withheld: can.close.allowed
        ? null
        : workspace.state === "landing"
          ? "Landing closes the Workspace itself."
          : withheldWords("Closing", can.close.reason),
      destructive: true,
    },
  ];
}

function copy(text: string, what: string): void {
  toast.promise(navigator.clipboard.writeText(text), {
    loading: "Copying…",
    success: `${what} copied`,
    error: `Couldn't copy the ${what.toLowerCase()}`,
  });
}
