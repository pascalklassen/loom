import { createFileRoute, notFound, Outlet } from "@tanstack/react-router";
import { projectsQuery, useProjects } from "../../../projects/projects-query.ts";
import { NothingHere } from "../../../shell/nothing-here.tsx";
import { InTheTrash } from "../../../trash/in-the-trash.tsx";
import { entryOfProject, trashQuery, useTrash } from "../../../trash/trash-query.ts";

/** Every page of a Project: there is nothing at them once it has gone, and the way back while it is in the Trash. */
export const Route = createFileRoute("/projects/$projectId")({
  loader: async ({ params: { projectId }, context: { queryClient } }) => {
    const projects = await queryClient.ensureQueryData(projectsQuery);
    if (projects.some(({ id }) => id === projectId)) return;
    if (!entryOfProject(await queryClient.ensureQueryData(trashQuery), projectId)) throw notFound();
  },
  component: function ProjectRoute() {
    const { projectId } = Route.useParams();
    const here = useProjects()?.some(({ id }) => id === projectId);
    const entry = entryOfProject(useTrash(), projectId);
    return entry && !here ? <InTheTrash entry={entry} /> : <Outlet />;
  },
  notFoundComponent: NothingHere,
});
