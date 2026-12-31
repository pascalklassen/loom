// Copies of a Page that the server makes: a duplicate, and a Template. A line says that one
// was made and offers Undo, which puts it into the Trash.

import { databaseOf, pageTitle, type Page } from "@loom/contract";
import { t } from "@loom/language";
import { toast } from "@loom/ui/components/sonner";
import { MutationObserver, type QueryClient } from "@tanstack/react-query";
import type { AnyRouter } from "@tanstack/react-router";
import { atOnce } from "../databases/database-query.ts";
import { openRow, useOrders } from "../databases/rows-beside.ts";
import { remember } from "../databases/ways-back.ts";
import { sayWithReason } from "../failure.ts";
import { addMade } from "../live/live-query.ts";
import { orpc } from "../rpc/client.ts";
import type { PageSearch } from "../search.ts";
import { pageLink } from "../shell/links.ts";
import { rowGoes } from "../trash/deleting.ts";
import { pagesQuery } from "./pages-query.ts";
import { allSent } from "./unsent-store.ts";

export async function copyOf(
  queryClient: QueryClient,
  page: Page,
  make: () => Promise<Page>,
  {
    failed,
    made,
    show,
  }: {
    failed: string;
    made: (copy: Page) => string;
    /** What happens with it before the line says so. */
    show?: ((copy: Page) => Promise<void> | void) | undefined;
  },
): Promise<void> {
  // The server copies what it has, so the last words have to be there.
  if (!(await allSent(page.id))) {
    toast.error(failed, { description: t("templates.lastNotSent") });
    return;
  }
  const call = make();
  const home = databaseOf(queryClient.getQueryData(pagesQuery.queryKey) ?? [], page);
  const goes = call.then(
    (copy) => rowGoes(queryClient, copy),
    () => null,
  );
  const act = home && remember(queryClient, home.id, goes);
  try {
    const copy = await call;
    addMade(queryClient, pagesQuery, copy);
    await show?.(copy);
    const undo = act?.undo ?? (() => void goes.then((way) => way?.()));
    const line = toast(made(copy), { action: { label: t("common.undo"), onClick: undo } });
    act?.saidBy(line);
  } catch (error) {
    sayWithReason(failed, error);
  }
}

/** Makes a copy right after the Page, with all in it. */
export const duplicatePage = (
  queryClient: QueryClient,
  page: Page,
  show?: (copy: Page) => Promise<void> | void,
): Promise<void> =>
  copyOf(
    queryClient,
    page,
    () =>
      new MutationObserver(queryClient, orpc.page.duplicate.mutationOptions(atOnce)).mutate({
        pageId: page.id,
      }),
    {
      failed: t("pages.failed.duplicate", { title: pageTitle(page) }),
      made: (copy) => t("pages.duplicated", { title: pageTitle(copy) }),
      show,
    },
  );

/** The same for the Page that shows, or the row beside its list: the copy takes its place. */
export const duplicateHere = (router: AnyRouter, page: Page): Promise<void> =>
  duplicatePage(router.options.context.queryClient, page, async (copy) => {
    const { row }: PageSearch = router.state.location.search;
    const { pageId } = (router.state.matches.at(-1)?.params ?? {}) as { pageId?: string };
    if (pageId !== undefined && row === page.id) {
      openRow(router, { id: pageId }, copy.id, useOrders.getState().from);
    } else await router.navigate(pageLink(copy));
  });
