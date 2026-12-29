// The list of Pages, live from the server, without their text, and making,
// moving and marking one.

import {
  applyListDelta,
  movePage,
  type ListDelta,
  type Page,
  type PagePlace,
  type PageTarget,
} from "@loom/contract";
import { toast } from "@loom/ui/components/sonner";
import { hashKey, MutationObserver, useQuery, type QueryClient } from "@tanstack/react-query";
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

/** Pages as the tree and lists of them show them: without rows, which show in their Database. */
export function withoutRows(pages: readonly Page[]): Page[] {
  const databases = new Set(pages.filter(({ database }) => database).map(({ id }) => id));
  return pages.filter(({ parentId }) => parentId === null || !databases.has(parentId));
}

/** Pages made here with a name, until they open: their text is what comes next. */
const named = new Set<string>();

/** Whether a Page that opens was just made with a name; asked once. */
export function wasJustNamed(pageId: string): boolean {
  return named.delete(pageId);
}

/** Makes an empty Page there and opens it, with its title when it has one already, or as a Database. */
export async function newPage(
  router: AnyRouter,
  place: PagePlace,
  { title, database }: { title?: string; database?: true } = {},
): Promise<void> {
  const { queryClient } = router.options.context;
  const making = new MutationObserver(queryClient, orpc.page.create.mutationOptions());
  let page: Page;
  try {
    page = await making.mutate({
      ...place,
      ...(title ? { title } : {}),
      ...(database ? { database } : {}),
    });
  } catch (error) {
    toast.error(`Couldn't make the ${database ? "Database" : "Page"}: ${(error as Error).message}`);
    return;
  }
  // The page looks it up in the list, which the server's word of it may not have reached.
  addMade(queryClient, pagesQuery, page);
  if (title) named.add(page.id);
  await router.navigate(pageLink(page));
}

/** Moves a Page with all in it, and shows that before the server has answered. */
export async function movePageTo(
  queryClient: QueryClient,
  pageId: string,
  to: PageTarget,
): Promise<void> {
  const moved = movePage(pagesNow(queryClient), pageId, to);
  // The tree and "Move to…" offer no such place; the Page may have gone since.
  if (typeof moved === "string") return;
  const moving = new MutationObserver(queryClient, orpc.page.move.mutationOptions());
  await aheadOf(queryClient, moved, () => moving.mutate({ pageId, to }), "move the Page");
}

/** Gives a Page another icon, or none. */
export async function setPageIcon(
  queryClient: QueryClient,
  page: Page,
  icon: string | null,
): Promise<void> {
  const setting = new MutationObserver(queryClient, orpc.page.setIcon.mutationOptions());
  await aheadOf(
    queryClient,
    [{ ...page, icon }],
    () => setting.mutate({ pageId: page.id, icon }),
    "change the icon",
  );
}

const pagesNow = (queryClient: QueryClient): Page[] =>
  queryClient.getQueryData(pagesQuery.queryKey) ?? [];

/**
 * Shows Pages as a call is about to make them. The server's own word follows by the
 * list; if it refuses, what nobody changed since is put back, and the person is told.
 */
async function aheadOf(
  queryClient: QueryClient,
  changed: readonly Page[],
  call: () => Promise<unknown>,
  attempt: string,
): Promise<void> {
  const before = new Map(pagesNow(queryClient).map((page) => [page.id, page]));
  const ahead = new Map(changed.map((page) => [page.id, page]));
  const swap = (swapped: (page: Page) => Page) =>
    queryClient.setQueryData<Page[]>(pagesQuery.queryKey, (pages) => pages?.map(swapped));
  swap((page) => ahead.get(page.id) ?? page);
  try {
    await call();
  } catch (error) {
    // The cache keeps its own copies.
    const untouched = (page: Page) => hashKey([page]) === hashKey([ahead.get(page.id)]);
    swap((page) => (untouched(page) ? (before.get(page.id) ?? page) : page));
    toast.error(`Couldn't ${attempt}: ${(error as Error).message}`);
  }
}
