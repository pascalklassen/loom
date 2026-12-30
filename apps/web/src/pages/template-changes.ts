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
import { toast } from "@loom/ui/components/sonner";
import { MutationObserver, type QueryClient } from "@tanstack/react-query";
import type { AnyRouter } from "@tanstack/react-router";
import { aheadOf, atOnce } from "../databases/database-query.ts";
import { did, remember, rememberChanges } from "../databases/ways-back.ts";
import { sayWithReason } from "../failure.ts";
import { addMade } from "../live/live-query.ts";
import { projectsQuery } from "../projects/projects-query.ts";
import { orpc } from "../rpc/client.ts";
import { pageLink } from "../shell/links.ts";
import { rowGoes } from "../trash/deleting.ts";
import { newPage, pagesQuery } from "./pages-query.ts";
import { allSent } from "./unsent-store.ts";

/** Makes one and opens it, in a Database or directly in a Project. */
export const newTemplate = (router: AnyRouter, place: PagePlace): Promise<void> =>
  newPage(router, place, { template: true });

/** Copies a Page as a Template of its Database, or else of its Project, and opens that. */
export async function saveAsTemplate(router: AnyRouter, page: Page): Promise<void> {
  const queryClient: QueryClient = router.options.context.queryClient;
  // The server copies what it has, so the last words have to be there.
  if (!(await allSent(page.id))) {
    toast.error("Couldn't save it as a Template", {
      description: "What you typed last isn't sent yet.",
    });
    return;
  }
  const saving = new MutationObserver(
    queryClient,
    orpc.page.saveAsTemplate.mutationOptions(atOnce),
  );
  const call = saving.mutate({ pageId: page.id });
  const home = databaseOf(queryClient.getQueryData(pagesQuery.queryKey) ?? [], page);
  const goes = call.then(
    (template) => rowGoes(queryClient, template),
    () => null,
  );
  const act = home && remember(queryClient, home.id, goes);
  try {
    const template = await call;
    addMade(queryClient, pagesQuery, template);
    await router.navigate(pageLink(template));
    const projects = queryClient.getQueryData(projectsQuery.queryKey) ?? [];
    const project = projects.find(({ id }) => id === template.projectId);
    const whose = home ? pageTitle(home) : (project?.name ?? t("templates.itsProject"));
    const undo = act?.undo ?? (() => void goes.then((way) => way?.()));
    const line = toast(t("templates.saved", { home: whose }), {
      action: { label: t("common.undo"), onClick: undo },
    });
    act?.saidBy(line);
  } catch (error) {
    sayWithReason(t("templates.saveFailed"), error);
  }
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
