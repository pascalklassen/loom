import { createFileRoute, redirect } from "@tanstack/react-router";
import { z } from "zod";
import { codeLink } from "../../../../../shell/links.ts";

// Tasks are now Workspaces: an old link to a Task's changes opens its
// Workspace's Code.
export const Route = createFileRoute("/projects/$projectId/tasks/$taskId/changes")({
  validateSearch: z.object({ file: z.string().min(1).optional().catch(undefined) }),
  beforeLoad: ({ params: { projectId, taskId }, search: { file } }) => {
    throw redirect({
      ...codeLink(
        { projectId, workspaceId: taskId },
        file ? { tab: `diff:${file}` } : { panel: "changes" },
      ),
      replace: true,
    });
  },
});
