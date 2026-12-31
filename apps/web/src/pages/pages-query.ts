// The list of Pages, live from the server, without their text, and making,
// moving and marking one.

import {
  applyListDelta,
  databaseOf,
  movePage,
  pageTitle,
  type ListDelta,
  type LoomTemplate,
  type Page,
  type PagePlace,
  type PageTarget,
  type StylePart,
  withStylePart,
} from "@loom/contract";
import { listed, t } from "@loom/language";
import { hashKey, MutationObserver, useQuery, type QueryClient } from "@tanstack/react-query";
import type { AnyRouter } from "@tanstack/react-router";
import { did, rememberChanges } from "../databases/ways-back.ts";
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

/** Moves a Page with all in it, and shows that before the server has answered. False when it stays. */
export async function movePageTo(
  queryClient: QueryClient,
  pageId: string,
  to: PageTarget,
): Promise<boolean> {
  const moved = movePage(pagesNow(queryClient), pageId, to);
  // The tree and "Move to…" offer no such place; the Page may have gone since.
  if (typeof moved === "string") return false;
  const moving = new MutationObserver(queryClient, orpc.page.move.mutationOptions());
  const pages = pagesNow(queryClient);
  const page = pages.find(({ id }) => id === pageId);
  // For Ctrl+Z it was done where the row was, or else where it is one now.
  const home = [page, moved.find(({ id }) => id === pageId)].flatMap(
    (each) => (each && databaseOf(pages, each)) ?? [],
  )[0];
  const call = () => {
    const calling = moving.mutate({ pageId, to });
    if (home) rememberChanges(queryClient, home.id, calling);
    return calling;
  };
  const answer = await aheadOf(queryClient, moved, call, t("pages.failed.move"));
  if (!answer) return false;
  if (!page || answer.left.length === 0) return true;
  did(
    queryClient,
    t("pages.movedWithout", { title: pageTitle(page), names: listed(answer.left) }),
    answer.changes,
    {
      description: t("pages.movedWithoutWhy", { count: answer.left.length }),
    },
  );
  return true;
}

/** Gives a row of a Database another title, and shows that before the server has answered. */
export async function renamePage(
  queryClient: QueryClient,
  page: Page,
  title: string,
): Promise<void> {
  const update = orpc.page.update.mutationOptions({ networkMode: "always" });
  const renaming = new MutationObserver(queryClient, update);
  const home = databaseOf(pagesNow(queryClient), page);
  const call = () => {
    // A copy of the Page that is open here too hears of it as of anyone's change.
    const input = { pageId: page.id, client: crypto.randomUUID(), title };
    const calling = renaming.mutate(input).then(({ changeId }) => ({ changes: [changeId] }));
    if (home) rememberChanges(queryClient, home.id, calling);
    return calling;
  };
  await aheadOf(
    queryClient,
    [{ ...page, title }],
    call,
    t("pages.failed.rename", { title: pageTitle(page) }),
    title && t("databases.failed.notKept", { value: title }),
  );
}

/** Moves several Pages of one place to another in one act, in the order they are in; a line says so and offers Undo. */
export async function movePagesTo(
  queryClient: QueryClient,
  pages: readonly Page[],
  to: PagePlace,
): Promise<void> {
  const known = pagesNow(queryClient);
  const home = databaseOf(known, pages[0]!);
  const moving = new MutationObserver(
    queryClient,
    orpc.page.moveSeveral.mutationOptions({ networkMode: "always" }),
  );
  // Each goes on top, so the last one goes first.
  let after = known;
  const ids = pages.map(({ id }) => id);
  for (const id of ids.toReversed()) {
    const moved = movePage(after, id, { in: to });
    if (typeof moved === "string") continue;
    const changed = new Map(moved.map((page) => [page.id, page]));
    after = after.map((page) => changed.get(page.id) ?? page);
  }
  const call = () => {
    const calling = moving.mutate({ pageIds: ids, to: { in: to } });
    if (home) rememberChanges(queryClient, home.id, calling);
    return calling;
  };
  const answer = await aheadOf(
    queryClient,
    after.filter((page, index) => page !== known[index]),
    call,
    t("pages.failed.moveSeveral", { count: ids.length }),
  );
  if (!answer) return;
  const { left, changes } = answer;
  did(queryClient, t("pages.movedSeveral", { count: ids.length }), changes, {
    description: left.length > 0 ? t("pages.movedSeveralWithout", { names: listed(left) }) : "",
  });
}

/** Shows a Page with this icon, before the server's own word of it. */
export function showIcon(queryClient: QueryClient, pageId: string, icon: string | null): void {
  queryClient.setQueryData<Page[]>(pagesQuery.queryKey, (pages) =>
    pages?.map((page) => (page.id === pageId ? { ...page, icon } : page)),
  );
}

/** Has a Page take all the width there is, or a column again, before the server has answered. */
export async function setWide(queryClient: QueryClient, page: Page, wide: boolean): Promise<void> {
  const setting = new MutationObserver(queryClient, orpc.page.setWide.mutationOptions());
  const call = () => setting.mutate({ pageId: page.id, wide });
  await aheadOf(queryClient, [{ ...page, wide }], call, t("pages.failed.width"));
}

/** Locks a Page, or unlocks it, before the server has answered. False when it was refused. */
export async function setLocked(
  queryClient: QueryClient,
  page: Page,
  locked: boolean,
): Promise<boolean> {
  const setting = new MutationObserver(queryClient, orpc.page.setLocked.mutationOptions());
  const { locked: _before, ...others } = page;
  const answer = await aheadOf(
    queryClient,
    [{ ...others, ...(locked ? { locked } : {}) }],
    () => setting.mutate({ pageId: page.id, locked }),
    t(locked ? "pages.failed.lock" : "pages.failed.unlock"),
  );
  return answer !== null;
}

/** Changes parts of how a Page looks before the server has answered. False when it was refused. */
export async function setLook(
  queryClient: QueryClient,
  page: Page,
  changes: readonly StylePart[],
): Promise<boolean> {
  const setting = new MutationObserver(queryClient, orpc.page.setStyle.mutationOptions());
  const { style: before, ...others } = page;
  const style = changes.reduce(withStylePart, before);
  // One after the other, as each is a change of its own in the Page's history.
  const call = async () => {
    for (const change of changes) await setting.mutate({ pageId: page.id, change });
  };
  const changed = { ...others, ...(style ? { style } : {}) };
  const isCover = changes.some(({ part }) => part === "cover");
  const failed = t(isCover ? "pages.failed.cover" : "pages.failed.style");
  return (await aheadOf(queryClient, [changed], call, failed)) !== null;
}

const pagesNow = (queryClient: QueryClient): Page[] =>
  queryClient.getQueryData(pagesQuery.queryKey) ?? [];

/**
 * Shows Pages as a call is about to make them. The server's own word follows by the
 * list; if it refuses, what nobody changed since is put back, and the person is told.
 */
async function aheadOf<Answer>(
  queryClient: QueryClient,
  changed: readonly Page[],
  call: () => Promise<Answer>,
  /** What is said if it is refused, and what is `left` then. */
  failed: string,
  left = "",
): Promise<Answer | null> {
  const putBack = showAhead(queryClient, changed);
  try {
    return await call();
  } catch (error) {
    putBack();
    sayWithReason(failed, error, left ? { after: left } : {});
    return null;
  }
}

/** Shows them, and answers with the way back for when that is refused. */
function showAhead(queryClient: QueryClient, changed: readonly Page[]): () => void {
  const before = new Map(pagesNow(queryClient).map((page) => [page.id, page]));
  const ahead = new Map(changed.map((page) => [page.id, page]));
  const swap = (swapped: (page: Page) => Page) =>
    queryClient.setQueryData<Page[]>(pagesQuery.queryKey, (pages) => pages?.map(swapped));
  swap((page) => ahead.get(page.id) ?? page);
  // The cache keeps its own copies.
  const untouched = (page: Page) => hashKey([page]) === hashKey([ahead.get(page.id)]);
  return () => swap((page) => (untouched(page) ? (before.get(page.id) ?? page) : page));
}

/** Shows Pages with other titles while another call does that, and answers with the way back. */
export function showRetitled(
  queryClient: QueryClient,
  titles: ReadonlyMap<string, string>,
): () => void {
  const renamed = pagesNow(queryClient).flatMap((page) => {
    const title = titles.get(page.id);
    return title === undefined ? [] : [{ ...page, title }];
  });
  return showAhead(queryClient, renamed);
}

/** Shows a Page moved while another call does that, and answers with the way back. */
export function showMoved(queryClient: QueryClient, pageId: string, to: PageTarget): () => void {
  const moved = movePage(pagesNow(queryClient), pageId, to);
  return showAhead(queryClient, typeof moved === "string" ? [] : moved);
}
