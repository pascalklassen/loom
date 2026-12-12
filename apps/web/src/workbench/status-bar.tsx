// The status bar (Relay): the branch of the checkout on the left, the server's
// health on the right. Changes, the Check and the editor's position join it
// with their steps.

import { GitBranch } from "lucide-react";
import { useProjects } from "../projects/projects-query.ts";
import { useWorkspace } from "../workspaces/workspaces-query.ts";
import type { WorkbenchPlace } from "./place.ts";
import { ServerStatus } from "./server-status.tsx";

export function StatusBar({ place }: { place: WorkbenchPlace }) {
  const branch = useBranch(place);
  return (
    <footer
      aria-label="Status"
      className="flex h-6 shrink-0 items-center gap-4 border-t bg-chrome px-3 text-xs text-chrome-foreground"
    >
      {branch && (
        <span className="flex min-w-0 items-center gap-1.5" data-testid="branch">
          <GitBranch aria-hidden className="size-3.5 shrink-0" />
          <span className="sr-only">Branch</span>
          <span className="truncate font-mono">{branch}</span>
        </span>
      )}
      <span className="ml-auto">
        <ServerStatus />
      </span>
    </footer>
  );
}

/** A Workspace's branch, or the base branch of a Project's main checkout. */
function useBranch(place: WorkbenchPlace): string | undefined {
  const workspace = useWorkspace(place.workspaceId ?? "");
  const project = useProjects()?.find((candidate) => candidate.id === place.projectId);
  if (place.workspaceId) return workspace?.worktree?.branch;
  return project?.baseBranch;
}
