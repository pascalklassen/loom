// The daily notes, live from the server: which Database keeps them, and which is
// today's. A window never works out what day it is (`useToday`), nor makes a note but by
// asking for today's.

import type { DailyNotes, Page } from "@loom/contract";
import { toast } from "@loom/ui/components/sonner";
import { MutationObserver, useQuery, type QueryClient } from "@tanstack/react-query";
import type { AnyRouter } from "@tanstack/react-router";
import { atOnce } from "../databases/database-query.ts";
import { addMade, liveQueryOptions, streamOf } from "../live/live-query.ts";
import { pagesQuery, startInText } from "../pages/pages-query.ts";
import { client, orpc } from "../rpc/client.ts";
import { whyFailed } from "../rpc/connection.ts";
import { pageLink, todayLink } from "../shell/links.ts";

export const dailyNotesQuery = liveQueryOptions<DailyNotes, DailyNotes>({
  queryKey: ["dailyNotes", "get"],
  open: (resumeFrom, signal) =>
    streamOf(client.dailyNotes.get(undefined, { lastEventId: resumeFrom, signal })),
  apply: (_, now) => now,
});

/** Undefined until they are known. */
export const useDailyNotes = (): DailyNotes | undefined => useQuery(dailyNotesQuery).data;

export const isDailyNotes = (queryClient: QueryClient, databaseId: string): boolean =>
  queryClient.getQueryData(dailyNotesQuery.queryKey)?.databaseId === databaseId;

/** Shows what a call made before the server's own word of it, which may have come first. */
function known(queryClient: QueryClient, next: (now: DailyNotes) => DailyNotes): void {
  queryClient.setQueryData<DailyNotes>(dailyNotesQuery.queryKey, (now) => now && next(now));
}

/** Makes the Database for them in a Project. Throws when that failed. */
export async function keepIn(queryClient: QueryClient, projectId: string): Promise<Page> {
  const keeping = new MutationObserver(queryClient, orpc.dailyNotes.keepIn.mutationOptions(atOnce));
  const database = await keeping.mutate({ projectId });
  addMade(queryClient, pagesQuery, database);
  known(queryClient, (now) =>
    now.databaseId === database.id ? now : { databaseId: database.id, todaysId: null },
  );
  return database;
}

/**
 * Today's note, made if there is none yet; one that is new opens at its text. Null
 * without a Database for it. Throws when that failed.
 */
export async function todaysNote(queryClient: QueryClient): Promise<Page | null> {
  const opening = new MutationObserver(
    queryClient,
    orpc.dailyNotes.openToday.mutationOptions(atOnce),
  );
  const before = queryClient.getQueryData(dailyNotesQuery.queryKey)?.todaysId;
  const note = await opening.mutate(undefined);
  if (!note) return null;
  if (note.id !== before) startInText(note.id);
  addMade(queryClient, pagesQuery, note);
  known(queryClient, (now) => ({ ...now, todaysId: note.id }));
  return note;
}

/** Opens today's note, from the Database that keeps them: what New does there. */
export async function openToday(router: AnyRouter): Promise<void> {
  try {
    const note = await todaysNote(router.options.context.queryClient);
    // Without one the page of Today says why.
    await router.navigate(note ? pageLink(note) : todayLink);
  } catch (error) {
    toast.error("Couldn't open today's note", { description: whyFailed(error) });
  }
}

/** The way to today's note; until there is one, to the page that makes it. */
export function useTodaysLink() {
  const todaysId = useDailyNotes()?.todaysId;
  return todaysId ? pageLink({ id: todaysId }) : todayLink;
}
