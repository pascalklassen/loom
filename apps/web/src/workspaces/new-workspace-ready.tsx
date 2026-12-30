// Tells the person a Workspace they created is ready, or couldn't start, when
// they have moved on from it by then: New Workspace opens the new Workspace,
// but its Worktree and setup take a while, and "Create more" stays put.

import { t } from "@loom/language";
import { toast } from "@loom/ui/components/sonner";
import { useQuery } from "@tanstack/react-query";
import { useParams, useRouter } from "@tanstack/react-router";
import { useEffect } from "react";
import { readiness, useNewWorkspaceStore } from "./new-workspace-store.ts";
import { workspacesQuery } from "./workspaces-query.ts";

/** Mounted once, beside the toasts. */
export function NewWorkspaceReady() {
  const pending = useNewWorkspaceStore((state) => state.pending);
  const unwatch = useNewWorkspaceStore((state) => state.unwatch);
  const workspaces = useQuery({ ...workspacesQuery, enabled: pending.length > 0 }).data;
  const { workspaceId: here } = useParams({ strict: false }) as { workspaceId?: string };
  const router = useRouter();

  useEffect(() => {
    for (const id of pending) {
      const workspace = workspaces?.find((each) => each.id === id);
      const outcome = workspace && readiness(workspace);
      if (!workspace || !outcome) continue;
      unwatch(id);
      // The person is looking at it: its page says how it went.
      if (here === id) continue;
      const open = {
        label: t("common.open"),
        onClick: () =>
          void router.navigate({
            to: "/projects/$projectId/workspaces/$workspaceId",
            params: { projectId: workspace.projectId, workspaceId: id },
          }),
      };
      if (outcome === "ready")
        toast.success(t("workspaces.new.ready", { title: workspace.title }), { action: open });
      else
        toast.error(t("workspaces.new.notStarted", { title: workspace.title }), { action: open });
    }
  }, [pending, workspaces, here, unwatch, router]);
  return null;
}
