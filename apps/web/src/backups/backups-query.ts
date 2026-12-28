// How the backups are doing, live from the server: Settings shows it, and the
// Inbox when the second copy is late.

import type { BackupStatus } from "@loom/contract";
import { useQuery } from "@tanstack/react-query";
import { useNeedsYouCount } from "../chats/sessions-query.ts";
import { liveQueryOptions, streamOf } from "../live/live-query.ts";
import { client } from "../rpc/client.ts";

export const backupsQuery = liveQueryOptions<BackupStatus, BackupStatus>({
  queryKey: ["backup", "status"],
  open: (resumeFrom, signal) =>
    streamOf(client.backup.status(undefined, { lastEventId: resumeFrom, signal })),
  apply: (_, status) => status,
});

/** Undefined until the first snapshot. */
export function useBackups(): BackupStatus | undefined {
  return useQuery(backupsQuery).data;
}

/** The second copy when it is late enough for the Inbox: for how many days, and why. */
export function useLateCopy(): { days: number; why: string } | undefined {
  const copy = useBackups()?.secondCopy;
  return copy?.lateDays && copy.problem ? { days: copy.lateDays, why: copy.problem } : undefined;
}

/** How many things the Inbox holds; undefined until the Sessions are known. */
export function useInboxCount(): number | undefined {
  const sessions = useNeedsYouCount();
  const late = useLateCopy();
  return sessions === undefined ? undefined : sessions + (late ? 1 : 0);
}
