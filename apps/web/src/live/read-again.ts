// Pushed events put into Query race the reads Query runs itself: a read that
// started before an event answers from before it, and its answer replaces the
// event's for good. And Query won't cancel a query's first read to start
// another: an invalidation then waits on that read, from before the event.

import type { QueryClient, QueryKey } from "@tanstack/react-query";

/**
 * Reads the query again: at once (a running read with data is cancelled for
 * it), or, while its first read runs, as soon as that has answered.
 */
export function readAgain(queryClient: QueryClient, queryKey: QueryKey): void {
  const query = queryClient.getQueryCache().find({ queryKey, exact: true });
  const firstRead = query?.state.data === undefined ? query?.promise : undefined;
  if (!firstRead) {
    void queryClient.invalidateQueries({ queryKey, exact: true });
    return;
  }
  void firstRead
    .catch(() => {})
    .then(() => queryClient.invalidateQueries({ queryKey, exact: true }));
}

/** After an event was put into the query: reads it again if a read of it runs now. */
export function readAgainIfReading(queryClient: QueryClient, queryKey: QueryKey): void {
  if (queryClient.getQueryCache().find({ queryKey, exact: true })?.promise) {
    readAgain(queryClient, queryKey);
  }
}
