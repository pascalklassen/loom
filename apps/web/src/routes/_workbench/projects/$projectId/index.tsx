import { createFileRoute, notFound } from "@tanstack/react-router";
import { projectsQuery } from "../../../../projects/projects-query.ts";

/** A Project's main checkout in the workbench. */
export const Route = createFileRoute("/_workbench/projects/$projectId/")({
  loader: async ({ params, context }) => {
    const projects = await context.queryClient.ensureQueryData(projectsQuery);
    if (!projects.some((project) => project.id === params.projectId)) throw notFound();
  },
});
