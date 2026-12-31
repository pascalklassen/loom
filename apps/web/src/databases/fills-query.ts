// What Claude is filling in for the rows of a Database right now, live from the server. It is
// followed only where a Property has Claude fill it in.

import type { FillsNow, Page } from "@loom/contract";
import { useQuery } from "@tanstack/react-query";
import { liveQueryOptions, streamOf } from "../live/live-query.ts";
import { client } from "../rpc/client.ts";

export const fillsQuery = (databaseId: string) =>
  liveQueryOptions<FillsNow, FillsNow>({
    queryKey: ["database", databaseId, "fills"],
    open: (resumeFrom, signal) =>
      streamOf(client.database.fills({ databaseId }, { lastEventId: resumeFrom, signal })),
    apply: (_, now) => now,
  });

/** Whether Claude is at this row. */
export function useIsFilling({ id, parentId }: Page): boolean {
  const { data } = useQuery({
    ...fillsQuery(parentId ?? ""),
    enabled: parentId !== null,
    select: ({ rows }) => rows.includes(id),
  });
  return data === true;
}
