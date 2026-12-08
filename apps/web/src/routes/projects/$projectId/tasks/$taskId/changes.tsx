import { createFileRoute, notFound } from "@tanstack/react-router";
import { z } from "zod";
import { projectsQuery } from "../../../../../projects/projects-query.ts";
import { ChangesView } from "../../../../../tasks/changes-view.tsx";
import { tasksQuery } from "../../../../../tasks/tasks-query.ts";

export const Route = createFileRoute("/projects/$projectId/tasks/$taskId/changes")({
  /** The open file, relative to the repository root. */
  validateSearch: z.object({ file: z.string().min(1).optional().catch(undefined) }),
  loader: async ({ params, context }) => {
    const [projects, tasks] = await Promise.all([
      context.queryClient.ensureQueryData(projectsQuery),
      context.queryClient.ensureQueryData(tasksQuery),
    ]);
    const project = projects.some((candidate) => candidate.id === params.projectId);
    const task = tasks.some(
      (candidate) => candidate.id === params.taskId && candidate.projectId === params.projectId,
    );
    if (!project || !task) throw notFound();
  },
  component: ChangesPage,
});

function ChangesPage() {
  const { projectId, taskId } = Route.useParams();
  const { file } = Route.useSearch();
  return <ChangesView key={taskId} projectId={projectId} taskId={taskId} file={file} />;
}
