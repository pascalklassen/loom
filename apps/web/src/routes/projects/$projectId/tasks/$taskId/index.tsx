import { createFileRoute, redirect } from "@tanstack/react-router";

// Tasks are now Workspaces (docs/decisions/workspaces.md). Links sent before
// the rename, such as a push notification on a phone, still open.
export const Route = createFileRoute("/projects/$projectId/tasks/$taskId/")({
  beforeLoad: ({ params }) => {
    throw redirect({
      to: "/projects/$projectId/workspaces/$workspaceId",
      params: { projectId: params.projectId, workspaceId: params.taskId },
      replace: true,
    });
  },
});
