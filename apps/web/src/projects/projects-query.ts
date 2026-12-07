// The Projects list, live from the server (plan steps 3.4 and 3.5).

import { useQuery } from "@tanstack/react-query";
import { applyListDelta, type ListDelta, type Project } from "@loom/contract";
import { liveQueryOptions, streamOf } from "../live/live-query.ts";
import { client } from "../rpc/client.ts";

export const projectsQuery = liveQueryOptions<Project[], ListDelta<Project>>({
  queryKey: ["project", "list"],
  open: (resumeFrom, signal) =>
    streamOf(client.project.list(undefined, { lastEventId: resumeFrom, signal })),
  apply: applyListDelta,
});

/** Every Project, or undefined until the first snapshot. */
export function useProjects(): Project[] | undefined {
  return useQuery(projectsQuery).data;
}
