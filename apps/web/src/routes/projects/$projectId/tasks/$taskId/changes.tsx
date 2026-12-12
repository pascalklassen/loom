import { createFileRoute, redirect } from "@tanstack/react-router";

// Tasks are now Workspaces (docs/decisions/workspaces.md): an old link to a
// Task's changes opens its Workspace (the Changes page went with plan step 8.9).
export const Route = createFileRoute("/projects/$projectId/tasks/$taskId/changes")({
  beforeLoad: ({ params, search }) => {
    throw redirect({
      to: "/projects/$projectId/workspaces/$workspaceId",
      params: { projectId: params.projectId, workspaceId: params.taskId },
      search: (search as { file?: string }).file
        ? { tab: `diff:${(search as { file: string }).file}` }
        : {},
      replace: true,
    });
  },
});
