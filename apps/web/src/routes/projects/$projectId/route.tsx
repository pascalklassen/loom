import { createFileRoute, notFound } from "@tanstack/react-router";
import { projectsQuery } from "../../../projects/projects-query.ts";
import { NothingHere } from "../../../shell/nothing-here.tsx";

/** Every page of a Project: there is nothing at them once it has gone. */
export const Route = createFileRoute("/projects/$projectId")({
  loader: async ({ params, context: { queryClient } }) => {
    const projects = await queryClient.ensureQueryData(projectsQuery);
    if (!projects.some((project) => project.id === params.projectId)) throw notFound();
  },
  notFoundComponent: NothingHere,
});
