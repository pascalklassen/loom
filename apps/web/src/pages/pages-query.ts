// The list of Pages, live from the server, without their text, and making one.

import { applyListDelta, type ListDelta, type Page, type PagePlace } from "@loom/contract";
import { toast } from "@loom/ui/components/sonner";
import { MutationObserver, useQuery } from "@tanstack/react-query";
import type { AnyRouter } from "@tanstack/react-router";
import { addMade, liveQueryOptions, streamOf } from "../live/live-query.ts";
import { client, orpc } from "../rpc/client.ts";
import { pageLink } from "../shell/links.ts";

export const pagesQuery = liveQueryOptions<Page[], ListDelta<Page>>({
  queryKey: ["page", "list"],
  open: (resumeFrom, signal) =>
    streamOf(client.page.list(undefined, { lastEventId: resumeFrom, signal })),
  apply: applyListDelta,
});

/** Every Page, the oldest first, or undefined until the first snapshot. */
export function usePages(): Page[] | undefined {
  return useQuery(pagesQuery).data;
}

/** Makes an empty Page there and opens it. */
export async function newPage(router: AnyRouter, place: PagePlace): Promise<void> {
  const { queryClient } = router.options.context;
  const making = new MutationObserver(queryClient, orpc.page.create.mutationOptions());
  let page: Page;
  try {
    page = await making.mutate(place);
  } catch (error) {
    toast.error(`Couldn't make the Page: ${(error as Error).message}`);
    return;
  }
  // The page looks it up in the list, which the server's word of it may not have reached.
  addMade(queryClient, pagesQuery, page);
  await router.navigate(pageLink(page));
}
