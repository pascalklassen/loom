// The Projects list, live from the server (plan steps 3.4 and 3.5).

import { useQuery } from "@tanstack/react-query";
import { applyListDelta, type ListDelta, type Project } from "@loom/contract";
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

/** Every Project in the person's order, or undefined until the first snapshot. */
export function useProjects(): Project[] | undefined {
  const projects = useQuery(projectsQuery).data;
  const order = useSettings()?.projectOrder;
  if (!projects) return undefined;
  return order ? orderProjects(projects, order) : projects;
}
