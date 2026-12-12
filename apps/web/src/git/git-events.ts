// A Workspace's git status, kept fresh by its stream (plan step 8.9,
// docs/decisions/frontend-state.md, "Pushed events keep Query fresh"): a
// status the server sends replaces the cached one, a file event reads that
// file's open diffs again, and after a gap in the stream everything is read
// again.

import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { observeLive } from "../live/live-store.ts";
import { workspaceSource } from "../workspaces/workspaces-query.ts";
import { applyGitStatus, gitStatusKey, invalidateDiffs } from "./git-query.ts";

/** Follows the Workspace's git status into Query while mounted. */
export function useGitEvents(workspaceId: string | null): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!workspaceId) return;
    return observeLive(workspaceSource(workspaceId), {
      snapshot: () => {
        void queryClient.invalidateQueries({ queryKey: gitStatusKey(workspaceId), exact: true });
        invalidateDiffs(queryClient, workspaceId);
      },
      delta: (delta) => {
        if (delta.type === "git-status") applyGitStatus(queryClient, workspaceId, delta.status);
        if (delta.type === "files") {
          invalidateDiffs(
            queryClient,
            workspaceId,
            delta.changes.map((change) => change.path),
          );
        }
      },
    });
  }, [queryClient, workspaceId]);
}
