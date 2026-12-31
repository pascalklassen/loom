// What the person does with Templates: making one, saving a Page as one, starting an
// empty Page from one, and having every new row of a Database start from it.

import {
  databaseOf,
  pageTitle,
  type DatabaseSnapshot,
  type Page,
  type PagePlace,
} from "@loom/contract";
import { t } from "@loom/language";
import { MutationObserver, type QueryClient } from "@tanstack/react-query";
import type { AnyRouter } from "@tanstack/react-router";
import { aheadOf, atOnce } from "../databases/database-query.ts";
import { did, rememberChanges } from "../databases/ways-back.ts";
import { sayWithReason } from "../failure.ts";
import { projectsQuery } from "../projects/projects-query.ts";
import { orpc } from "../rpc/client.ts";
import { pageLink } from "../shell/links.ts";
import { copyOf } from "./copies.ts";
import { newPage, pagesQuery } from "./pages-query.ts";

/** Makes one and opens it, in a Database or directly in a Project. */
export const newTemplate = (router: AnyRouter, place: PagePlace): Promise<void> =>
  newPage(router, place, { template: true });

/** Copies a Page as a Template of its Database, or else of its Project, and opens that. */
export function saveAsTemplate(router: AnyRouter, page: Page): Promise<void> {
  const queryClient: QueryClient = router.options.context.queryClient;
  const saving = new MutationObserver(
    queryClient,
    orpc.page.saveAsTemplate.mutationOptions(atOnce),
  );
  return copyOf(queryClient, page, () => saving.mutate({ pageId: page.id }), {
    doing: t("templates.saving"),
    failed: t("templates.saveFailed"),
    made: (template) => {
      const home = databaseOf(queryClient.getQueryData(pagesQuery.queryKey) ?? [], page);
      const projects = queryClient.getQueryData(projectsQuery.queryKey) ?? [];
      const project = projects.find(({ id }) => id === template.projectId);
      return t("templates.saved", {
        home: home ? pageTitle(home) : (project?.name ?? t("templates.itsProject")),
      });
    },
    show: (template) => router.navigate(pageLink(template)),
  });
}

/** Gives a Page without a text what a Template has, but for the title. False when that failed, which it says. */
export async function startFrom(
  queryClient: QueryClient,
  page: Page,
  template: Page,
): Promise<boolean> {
  const starting = new MutationObserver(queryClient, orpc.page.startFrom.mutationOptions(atOnce));
  const call = starting.mutate({ pageId: page.id, template: template.id });
  const home = databaseOf(queryClient.getQueryData(pagesQuery.queryKey) ?? [], page);
  if (home) rememberChanges(queryClient, home.id, call);
  try {
    const { changes } = await call;
    did(queryClient, t("templates.started", { template: pageTitle(template) }), changes);
    return true;
  } catch (error) {
    sayWithReason(t("templates.startFailed", { template: pageTitle(template) }), error);
    return false;
  }
}

/** Has every new row of a Database start from this Template, or with null empty again. */
export async function setEveryTemplate(
  queryClient: QueryClient,
  databaseId: string,
  template: Page | null,
): Promise<void> {
  const setting = new MutationObserver(
    queryClient,
    orpc.database.setEveryTemplate.mutationOptions(atOnce),
  );
  await aheadOf(
    queryClient,
    { databaseId, apply: (known) => withEveryTemplate(known, template?.id) },
    () => setting.mutate({ databaseId, template: template?.id ?? null }),
    t("databases.failed.everyTemplate"),
  );
}

function withEveryTemplate(known: DatabaseSnapshot, id: string | undefined): DatabaseSnapshot {
  const { everyTemplate: _was, ...setup } = known.setup;
  return { ...known, setup: id === undefined ? setup : { ...setup, everyTemplate: id } };
}
