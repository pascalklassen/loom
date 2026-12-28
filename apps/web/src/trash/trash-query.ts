// What is in the Trash, live from the server.

import { applyListDelta, type ListDelta, type TrashEntry } from "@loom/contract";
import { useQuery } from "@tanstack/react-query";
import { liveQueryOptions, streamOf } from "../live/live-query.ts";
import { client } from "../rpc/client.ts";
import type { Known } from "../shell/trail.ts";

export const trashQuery = liveQueryOptions<TrashEntry[], ListDelta<TrashEntry>>({
  queryKey: ["trash", "list"],
  open: (resumeFrom, signal) =>
    streamOf(client.trash.list(undefined, { lastEventId: resumeFrom, signal })),
  apply: applyListDelta,
});

/** Everything in the Trash, the newest first, or undefined until the first snapshot. */
export function useTrash(): TrashEntry[] | undefined {
  return useQuery(trashQuery).data?.toSorted((a, b) => b.at - a.at);
}

/** The entry a Page is in the Trash with: its own, or that of what it went with. */
export const entryOfPage = (trash: readonly TrashEntry[] | undefined, pageId: string) =>
  trash?.find(({ pages }) => pages.some(({ id }) => id === pageId));

export const entryOfProject = (trash: readonly TrashEntry[] | undefined, projectId: string) =>
  trash?.find((entry) => entry.kind === "project" && entry.id === projectId);

/** What Loom holds with what is in the Trash, to name things that are there and what they were in. */
export function withTrash(known: Known, trash: readonly TrashEntry[]): Known {
  return {
    ...known,
    projects: [
      ...known.projects,
      ...trash.flatMap((entry) => (entry.kind === "project" ? [entry.project] : [])),
    ],
    pages: [...known.pages, ...trash.flatMap(({ pages }) => pages)],
  };
}
