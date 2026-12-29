// The export under way, or the last one, live from the server. Followed only while it
// matters to this window: export-dialog.tsx.

import type { ExportStatus } from "@loom/contract";
import { liveQueryOptions, streamOf } from "../live/live-query.ts";
import { client } from "../rpc/client.ts";

export const exportQuery = liveQueryOptions<ExportStatus | null, ExportStatus | null>({
  queryKey: ["export", "status"],
  open: (resumeFrom, signal) =>
    streamOf(client.export.status(undefined, { lastEventId: resumeFrom, signal })),
  apply: (_, status) => status,
});
