// The open Tasks of every Database, live from the server. What each is called, which
// Project it is in and how they stand among each other are in the other live lists:
// `useTasks` puts them together.

import type { OpenTasks, OpenTasksDelta, RowValues } from "@loom/contract";
import { withTasksChanged } from "@loom/databases";
import { liveQueryOptions, streamOf } from "../live/live-query.ts";
import { client } from "../rpc/client.ts";

export const openTasksQuery = liveQueryOptions<OpenTasks, OpenTasksDelta>({
  queryKey: ["database", "open-tasks"],
  open: (resumeFrom, signal) =>
    streamOf(client.database.openTasks(undefined, { lastEventId: resumeFrom, signal })),
  apply: withTasksChanged,
});

/** What this window gave a row. */
export interface Given {
  page: string;
  values: { [Property in keyof RowValues]: RowValues[Property] | null };
}

/** The list once one of its Tasks has another status, if these values have one. */
export function withStatus(known: OpenTasks, { page, values }: Given): OpenTasks {
  const task = known.tasks.find((each) => each.page === page);
  const its = known.statuses.find(({ databaseId }) => databaseId === task?.databaseId);
  const status = its && values[its.status.id];
  if (!task || typeof status !== "string" || status === task.status) return known;
  return withTasksChanged(known, { tasks: [{ ...task, status }], gone: [] });
}
