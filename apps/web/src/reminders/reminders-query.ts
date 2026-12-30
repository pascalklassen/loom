// What Loom reminds of and nobody has seen yet, live from the server.

import { applyListDelta, type ListDelta, type Reminded } from "@loom/contract";
import { liveQueryOptions, streamOf } from "../live/live-query.ts";
import { client } from "../rpc/client.ts";

export const remindersQuery = liveQueryOptions<Reminded[], ListDelta<Reminded>>({
  queryKey: ["reminder", "open"],
  open: (resumeFrom, signal) =>
    streamOf(client.reminder.open(undefined, { lastEventId: resumeFrom, signal })),
  apply: applyListDelta,
});
