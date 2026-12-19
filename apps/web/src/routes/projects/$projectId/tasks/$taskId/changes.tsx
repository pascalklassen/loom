import { createFileRoute, redirect } from "@tanstack/react-router";
import { z } from "zod";
import { panelId } from "../../../../../workbench/panel-kinds.ts";

// Tasks are now Workspaces: an old link to a Task's changes opens its Workspace
// (the Changes page is gone).
export const Route = createFileRoute("/projects/$projectId/tasks/$taskId/changes")({
  validateSearch: z.object({ file: z.string().min(1).optional().catch(undefined) }),
  beforeLoad: ({ params, search }) => {
    throw redirect({
      to: "/projects/$projectId/workspaces/$workspaceId",
      params: { projectId: params.projectId, workspaceId: params.taskId },
      search: search.file ? { tab: panelId({ kind: "diff", path: search.file }) } : {},
      replace: true,
    });
  },
});
