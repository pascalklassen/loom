import { createFileRoute, notFound } from "@tanstack/react-router";
import { projectsQuery } from "../../../../../../projects/projects-query.ts";
import { workspacesQuery } from "../../../../../../workspaces/workspaces-query.ts";

/** A Workspace in the workbench, with its own stored layout. */
export const Route = createFileRoute("/_workbench/projects/$projectId/workspaces/$workspaceId/")({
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
});
