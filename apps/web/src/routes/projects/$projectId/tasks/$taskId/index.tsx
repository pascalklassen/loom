import { createFileRoute, notFound } from "@tanstack/react-router";
import { projectsQuery } from "../../../../../projects/projects-query.ts";
import { TaskView } from "../../../../../tasks/task-view.tsx";
import { tasksQuery } from "../../../../../tasks/tasks-query.ts";

export const Route = createFileRoute("/projects/$projectId/tasks/$taskId/")({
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
  component: TaskPage,
});

function TaskPage() {
  const { taskId } = Route.useParams();
  // Keyed, so moving to another task starts from that task's own state.
  return <TaskView key={taskId} taskId={taskId} />;
}
