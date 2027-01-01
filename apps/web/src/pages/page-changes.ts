// What the person changes about a Page beside its text: where it is, its title and how it
// looks. Each is one act, which shows before the server has answered (ahead.ts).

import {
  databaseOf,
  movePage,
  pageTitle,
  withStylePart,
  type Page,
  type PagePlace,
  type PageTarget,
  type StylePart,
} from "@loom/contract";
import { listed, t } from "@loom/language";
import { MutationObserver, type QueryClient } from "@tanstack/react-query";
import { aheadOf } from "../databases/ahead.ts";
import { atOnce } from "../databases/database-query.ts";
import { did } from "../databases/ways-back.ts";
import { orpc } from "../rpc/client.ts";
import { pagesQuery } from "./pages-query.ts";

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
  const answer = await aheadOf(
    queryClient,
    { pages: moved, at: home?.id },
    () => moving.mutate({ pageId, to }),
    t("pages.failed.move"),
  );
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
  const update = orpc.page.update.mutationOptions(atOnce);
  const renaming = new MutationObserver(queryClient, update);
  const home = databaseOf(pagesNow(queryClient), page);
  // A copy of the Page that is open here too hears of it as of anyone's change.
  const input = { pageId: page.id, client: crypto.randomUUID(), title };
  await aheadOf(
    queryClient,
    { pages: [{ ...page, title }], at: home?.id },
    () => renaming.mutate(input).then(({ changeId }) => ({ changes: [changeId] })),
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
  const moving = new MutationObserver(queryClient, orpc.page.moveSeveral.mutationOptions(atOnce));
  // Each goes on top, so the last one goes first.
  let after = known;
  const ids = pages.map(({ id }) => id);
  for (const id of ids.toReversed()) {
    const moved = movePage(after, id, { in: to });
    if (typeof moved === "string") continue;
    const changed = new Map(moved.map((page) => [page.id, page]));
    after = after.map((page) => changed.get(page.id) ?? page);
  }
  const answer = await aheadOf(
    queryClient,
    { pages: after.filter((page, index) => page !== known[index]), at: home?.id },
    () => moving.mutate({ pageIds: ids, to: { in: to } }),
    t("pages.failed.moveSeveral", { count: ids.length }),
  );
  if (!answer) return;
  const { left, changes } = answer;
  did(queryClient, t("pages.movedSeveral", { count: ids.length }), changes, {
    description: left.length > 0 ? t("pages.movedSeveralWithout", { names: listed(left) }) : "",
  });
}

/** Has a Page take all the width there is, or a column again, before the server has answered. */
export async function setWide(queryClient: QueryClient, page: Page, wide: boolean): Promise<void> {
  const setting = new MutationObserver(queryClient, orpc.page.setWide.mutationOptions());
  const call = () => setting.mutate({ pageId: page.id, wide });
  await aheadOf(queryClient, { pages: [{ ...page, wide }] }, call, t("pages.failed.width"));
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
    { pages: [{ ...others, ...(locked ? { locked } : {}) }] },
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
  return (await aheadOf(queryClient, { pages: [changed] }, call, failed)) !== null;
}

const pagesNow = (queryClient: QueryClient): Page[] =>
  queryClient.getQueryData(pagesQuery.queryKey) ?? [];

/** The Pages that change as one goes there, as they will be; none where it can't. */
export function pagesMoved(queryClient: QueryClient, pageId: string, to: PageTarget): Page[] {
  const moved = movePage(pagesNow(queryClient), pageId, to);
  return typeof moved === "string" ? [] : moved;
}

/** The Pages that get another title, as they will be. */
export const pagesRetitled = (
  queryClient: QueryClient,
  titles: ReadonlyMap<string, string>,
): Page[] =>
  pagesNow(queryClient).flatMap((page) => {
    const title = titles.get(page.id);
    return title === undefined ? [] : [{ ...page, title }];
  });
