import { createFileRoute, notFound } from "@tanstack/react-router";
import { z } from "zod";
import { projectsQuery } from "../../../../../projects/projects-query.ts";
import { PageFrame } from "../../../../../workbench/page-frame.tsx";
import { ChangesView } from "../../../../../workspaces/changes-view.tsx";
import { workspacesQuery } from "../../../../../workspaces/workspaces-query.ts";

export const Route = createFileRoute("/projects/$projectId/workspaces/$workspaceId/changes")({
  /** The open file, relative to the repository root. */
  validateSearch: z.object({ file: z.string().min(1).optional().catch(undefined) }),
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
  component: ChangesPage,
});

function ChangesPage() {
  const { projectId, workspaceId } = Route.useParams();
  const { file } = Route.useSearch();
  return (
    <PageFrame>
      <ChangesView key={workspaceId} projectId={projectId} workspaceId={workspaceId} file={file} />
    </PageFrame>
  );
}
