import { createFileRoute, redirect } from "@tanstack/react-router";

// Tasks are now Workspaces (docs/decisions/workspaces.md): an old link to a
// Task's changes opens its Workspace's.
export const Route = createFileRoute("/projects/$projectId/tasks/$taskId/changes")({
  beforeLoad: ({ params, search }) => {
    throw redirect({
      to: "/projects/$projectId/workspaces/$workspaceId/changes",
      params: { projectId: params.projectId, workspaceId: params.taskId },
      search,
      replace: true,
    });
  },
});
