// How the backups are doing, live from the server: Settings shows it, and the
// Inbox when the second copy is late. And the backups themselves, for Settings.

import type { BackupStatus } from "@loom/contract";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useNeedsYouCount } from "../chats/sessions-query.ts";
import { liveQueryOptions, streamOf } from "../live/live-query.ts";
import { client, orpc } from "../rpc/client.ts";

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

/** Loom's own backups, in both places. They are read again when one is made or copied. */
export function useKeptBackups() {
  const status = useBackups();
  const made =
    status && `${status.madeAt} ${status.secondCopy?.folder} ${status.secondCopy?.copiedAt}`;
  const read = useRef(made);
  const queryClient = useQueryClient();
  useEffect(() => {
    if (made === undefined || made === read.current) return;
    if (read.current !== undefined) {
      void queryClient.invalidateQueries({ queryKey: orpc.backup.list.queryKey() });
    }
    read.current = made;
  }, [made, queryClient]);
  return useQuery(orpc.backup.list.queryOptions());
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
