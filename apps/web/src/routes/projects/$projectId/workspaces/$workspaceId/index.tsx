import { createFileRoute, notFound } from "@tanstack/react-router";
import { projectsQuery } from "../../../../../projects/projects-query.ts";
import { WorkspaceView } from "../../../../../workspaces/workspace-view.tsx";
import { workspacesQuery } from "../../../../../workspaces/workspaces-query.ts";

export const Route = createFileRoute("/projects/$projectId/workspaces/$workspaceId/")({
  loader: async ({ params, context }) => {
    const [projects, workspaces] = await Promise.all([
      context.queryClient.ensureQueryData(projectsQuery),
      context.queryClient.ensureQueryData(workspacesQuery),
    ]);
    const project = projects.some((candidate) => candidate.id === params.projectId);
    const workspace = workspaces.some(
      (candidate) =>
        candidate.id === params.workspaceId && candidate.projectId === params.projectId,
    );
    if (!project || !workspace) throw notFound();
  },
  component: WorkspacePage,
});

function WorkspacePage() {
  const { workspaceId } = Route.useParams();
  // Keyed, so moving to another workspace starts from that workspace's own state.
  return <WorkspaceView key={workspaceId} workspaceId={workspaceId} />;
}
