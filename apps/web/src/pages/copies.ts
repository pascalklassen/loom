// Copies of a Page that the server makes: a duplicate, and a Template. A line says that one
// was made and offers Undo, which puts it into the Trash.
// Until the copy is there, a line says that it is being made.

import { databaseOf, pageTitle, type Page } from "@loom/contract";
import { t } from "@loom/language";
import { toast } from "@loom/ui/components/sonner";
import { MutationObserver, type QueryClient } from "@tanstack/react-query";
import type { AnyRouter } from "@tanstack/react-router";
import { atOnce } from "../databases/database-query.ts";
import { openedIn, openRow, useOrders } from "../databases/rows-beside.ts";
import { remember } from "../databases/ways-back.ts";
import { sayWithReason } from "../failure.ts";
import { addMade } from "../live/live-query.ts";
import { orpc } from "../rpc/client.ts";
import type { PageSearch } from "../search.ts";
import { pageLink } from "../shell/links.ts";
import { rowGoes } from "../trash/deleting.ts";
import { spinnerAfterMs } from "../use-after.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { whyNoNewPage } from "./linked-pages.ts";
import { pagesQuery } from "./pages-query.ts";
import { allSent } from "./unsent-store.ts";

export async function copyOf(
  queryClient: QueryClient,
  page: Page,
  make: () => Promise<Page>,
  {
    doing,
    failed,
    made,
    show,
    leave,
  }: {
    /** Said while it takes longer than a moment. */
    doing: string;
    failed: string;
    made: (copy: Page) => string;
    /** What happens with it before the line says so. */
    show?: ((copy: Page) => Promise<void> | void) | undefined;
    /** What happens before Undo takes it away. */
    leave?: ((copy: Page) => Promise<void> | void) | undefined;
  },
): Promise<void> {
  let line: string | number | undefined;
  const timer = setTimeout(() => (line = toast.loading(doing)), spinnerAfterMs);
  const isOver = () => {
    clearTimeout(timer);
    if (line !== undefined) toast.dismiss(line);
  };
  // The server copies what it has, so the last words have to be there.
  if (!(await allSent(page.id))) {
    isOver();
    toast.error(failed, { description: t("templates.lastNotSent") });
    return;
  }
  const call = make();
  // Before anything else hears of it: the line is about the attempt.
  void call.then(isOver, isOver);
  const home = databaseOf(queryClient.getQueryData(pagesQuery.queryKey) ?? [], page);
  const goes = call.then(
    (copy) => async () => {
      await leave?.(copy);
      return rowGoes(queryClient, copy)();
    },
    () => null,
  );
  const act = home && remember(queryClient, home.id, goes);
  try {
    const copy = await call;
    addMade(queryClient, pagesQuery, copy);
    await show?.(copy);
    const undo = act?.undo ?? (() => void goes.then((way) => way?.()));
    const said = toast(made(copy), { action: { label: t("common.undo"), onClick: undo } });
    act?.saidBy(said);
  } catch (error) {
    sayWithReason(failed, error);
  }
}

/** Those on their way: a second press while one is made means the same copy. */
const beingCopied = new WeakMap<QueryClient, Set<string>>();

/** Makes a copy right after the Page, with all in it. */
export async function duplicatePage(
  queryClient: QueryClient,
  page: Page,
  { show, leave }: Pick<Parameters<typeof copyOf>[3], "show" | "leave"> = {},
): Promise<void> {
  const now = beingCopied.get(queryClient) ?? new Set();
  beingCopied.set(queryClient, now);
  if (now.has(page.id)) return;
  now.add(page.id);
  const making = new MutationObserver(queryClient, orpc.page.duplicate.mutationOptions(atOnce));
  const title = pageTitle(page);
  await copyOf(queryClient, page, () => making.mutate({ pageId: page.id }), {
    doing: t("pages.duplicating", { title }),
    failed: t("pages.failed.duplicate", { title }),
    made: (copy) => t("pages.duplicated", { title: pageTitle(copy) }),
    show,
    leave,
  }).finally(() => now.delete(page.id));
}

/** Why a Page can't be duplicated now, or null: the copy would stand in the same Workspace. */
export const whyNoDuplicate = (queryClient: QueryClient, page: Page): string | null =>
  whyNoNewPage(queryClient.getQueryData(workspacesQuery.queryKey) ?? [], page);

/**
 * The same for the Page that shows, or the row beside its list: the copy takes its place, and
 * gives it back once Undo takes it away.
 */
export function duplicateHere(router: AnyRouter, page: Page): Promise<void> {
  /** Has one show where the other does, if it does. */
  const inPlaceOf = async (other: Page, next: Page): Promise<void> => {
    const { row }: PageSearch = router.state.location.search;
    const { pageId } = (router.state.matches.at(-1)?.params ?? {}) as { pageId?: string };
    if (pageId !== undefined && row === other.id) {
      openRow(router, { id: pageId }, next.id, useOrders.getState().from, openedIn(router));
    } else if (pageId === other.id) await router.navigate(pageLink(next));
  };
  return duplicatePage(router.options.context.queryClient, page, {
    show: (copy) => inPlaceOf(page, copy),
    leave: (copy) => inPlaceOf(copy, page),
  });
}
