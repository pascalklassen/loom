// Where a quick note can go as a Task, live from the server: the desktop app's small
// window is there from Loom's start, and has to offer what there is when it opens.

import type { TaskDatabases } from "@loom/contract";
import { liveQueryOptions, streamOf } from "../live/live-query.ts";
import { client } from "../rpc/client.ts";

export const taskDatabasesQuery = liveQueryOptions<TaskDatabases, TaskDatabases>({
  queryKey: ["quickNote", "taskDatabases"],
  open: (resumeFrom, signal) =>
    streamOf(client.quickNote.taskDatabases(undefined, { lastEventId: resumeFrom, signal })),
  apply: (_, now) => now,
});
