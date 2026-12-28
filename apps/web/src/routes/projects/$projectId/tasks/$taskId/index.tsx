import { createFileRoute, redirect } from "@tanstack/react-router";
import { workspaceLink } from "../../../../../shell/links.ts";

// Tasks are now Workspaces. Links sent before the rename, such as a push
// notification on a phone, still open.
export const Route = createFileRoute("/projects/$projectId/tasks/$taskId/")({
  beforeLoad: ({ params: { projectId, taskId } }) => {
    throw redirect({ ...workspaceLink({ projectId, id: taskId }), replace: true });
  },
});
