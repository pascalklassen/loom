// The Projects list, live from the server.

import { useQuery, type QueryClient } from "@tanstack/react-query";
import { applyListDelta, hasRepository, type ListDelta, type Project } from "@loom/contract";
import { notFound } from "@tanstack/react-router";
import { liveQueryOptions, streamOf } from "../live/live-query.ts";
import { client } from "../rpc/client.ts";
import { useSettings } from "../settings/settings-query.ts";
import { orderProjects } from "./project-order.ts";

export const projectsQuery = liveQueryOptions<Project[], ListDelta<Project>>({
  queryKey: ["project", "list"],
  open: (resumeFrom, signal) =>
    streamOf(client.project.list(undefined, { lastEventId: resumeFrom, signal })),
  apply: applyListDelta,
});

/**
 * For the loader of an address that needs the Project's repository: without one there is
 * nothing at it. The Project's own route says what is there once the Project has gone.
 */
export async function requireRepository(
  queryClient: QueryClient,
  projectId: string,
): Promise<void> {
  const projects = await queryClient.ensureQueryData(projectsQuery);
  if (projects.some((each) => each.id === projectId && !hasRepository(each))) throw notFound();
}

/** Every Project in the person's order, or undefined until the first snapshot. */
export function useProjects(): Project[] | undefined {
  const projects = useQuery(projectsQuery).data;
  const order = useSettings()?.projectOrder;
  if (!projects) return undefined;
  return order ? orderProjects(projects, order) : projects;
}
