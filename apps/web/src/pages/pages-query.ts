// The list of Pages, live from the server, without their text, and making one. What the
// person changes about one is in page-changes.ts.

import {
  applyListDelta,
  type ListDelta,
  type LoomTemplate,
  type Page,
  type PagePlace,
} from "@loom/contract";
import { t } from "@loom/language";
import { MutationObserver, useQuery, type QueryClient } from "@tanstack/react-query";
import type { AnyRouter } from "@tanstack/react-router";
import { sayWithReason } from "../failure.ts";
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

/** Pages made here, until they open, with where the caret goes: what was given a name has that already. */
const justMade = new Map<string, "title" | "text">();

/** Has a Page that was just made open there, as one with a name does at its text. */
export const startAt = (pageId: string, at: "title" | "text"): void =>
  void justMade.set(pageId, at);

/** Where a Page that opens is written in first, if it was just made; asked once. */
export function whereToStart(pageId: string): "title" | "text" | undefined {
  const at = justMade.get(pageId);
  justMade.delete(pageId);
  return at;
}

/** What a new Page has from the start, if anything. */
interface MadeAs {
  title?: string;
  /** An empty one, or one that Loom's own Template makes, which has a name then. */
  database?: true | LoomTemplate;
  /** It is a Template itself. */
  template?: true;
  /** The Template it starts from. */
  from?: string;
}

/** Makes an empty Page there; null when that failed, which the person is told, with what is `left`. */
export async function makePage(
  queryClient: QueryClient,
  place: PagePlace,
  made: MadeAs = {},
  left?: string,
): Promise<Page | null> {
  const create = orpc.page.create.mutationOptions();
  const making = new MutationObserver(queryClient, create);
  try {
    const page = await making.mutate({ ...place, ...made });
    // The list may not have heard of it yet, and the Page is looked up there.
    addMade(queryClient, pagesQuery, page);
    return page;
  } catch (error) {
    const what = made.database ? "makeDatabase" : made.template ? "makeTemplate" : "makePage";
    sayWithReason(t(`pages.failed.${what}`), error, left ? { after: left } : {});
    return null;
  }
}

/** Opens a Page that was just made, with the caret in its title. */
export async function openAtTitle(router: AnyRouter, page: Page): Promise<void> {
  justMade.set(page.id, "title");
  await router.navigate(pageLink(page));
}

/** Makes a Page there and opens it: an empty one, or as `made` says. */
export async function newPage(
  router: AnyRouter,
  place: PagePlace,
  made: MadeAs = {},
): Promise<void> {
  const page = await makePage(router.options.context.queryClient, place, made);
  if (!page) return;
  justMade.set(page.id, made.title || typeof made.database === "string" ? "text" : "title");
  await router.navigate(pageLink(page));
}

/** Shows a Page with this icon, before the server's own word of it. */
export function showIcon(queryClient: QueryClient, pageId: string, icon: string | null): void {
  queryClient.setQueryData<Page[]>(pagesQuery.queryKey, (pages) =>
    pages?.map((page) => (page.id === pageId ? { ...page, icon } : page)),
  );
}
