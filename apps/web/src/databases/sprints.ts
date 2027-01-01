// The sprints of a Database of Tasks (docs/adr/0025), from the "…" of its Views: setting
// them up, and having the open Tasks go on in the next one.

import { pageTitle, rowsIn, type Day, type Page } from "@loom/contract";
import { inSprint, leftOver, sprintProperty, statusOf } from "@loom/databases";
import { t } from "@loom/language";
import { MutationObserver, type QueryClient } from "@tanstack/react-query";
import { sayWithReason } from "../failure.ts";
import { addMade } from "../live/live-query.ts";
import { pagesQuery } from "../pages/pages-query.ts";
import { orpc } from "../rpc/client.ts";
import type { TreeMenuItem } from "../shell/tree-menu.tsx";
import { atOnce, did, type OpenDatabase } from "./database-query.ts";
import { setRows } from "./row-changes.ts";
import { didWithPages } from "./ways-back.ts";

/** Gives a Database of Tasks its sprints. Answers with its new View of the current one; null when it failed, which it says. */
export async function addSprints(
  queryClient: QueryClient,
  { id: databaseId }: Page,
  asked: { weeks: number; from: Day },
): Promise<string | null> {
  const adding = new MutationObserver(
    queryClient,
    orpc.database.addSprints.mutationOptions(atOnce),
  );
  try {
    const { sprints, view, changes } = await adding.mutate({ databaseId, ...asked });
    addMade(queryClient, pagesQuery, sprints);
    didWithPages(queryClient, databaseId, {
      words: t("databases.sprints.added", { sprints: pageTitle(sprints) }),
      changes,
    });
    return view;
  } catch (error) {
    sayWithReason(t("databases.failed.sprints"), error);
    return null;
  }
}

const nameOf = (queryClient: QueryClient, sprint: string) => {
  const page = queryClient.getQueryData(pagesQuery.queryKey)?.find(({ id }) => id === sprint);
  return page ? pageTitle(page) : t("common.untitled");
};

/** For the "…" of a View of Tasks: `add` opens the panel that asks how long a sprint is. */
export function sprintItems(
  queryClient: QueryClient,
  {
    page,
    database: { setup, valuesOf },
    pages,
    add,
  }: {
    page: Page;
    database: OpenDatabase;
    /** Every Page: all its rows count, whatever the View shows. */
    pages: readonly Page[];
    add: () => void;
  },
): TreeMenuItem[] {
  if (!statusOf(setup)) return [];
  if (!sprintProperty(setup)) {
    return page.template ? [] : [{ label: t("databases.sprints.add"), run: add }];
  }
  const left = leftOver(setup, rowsIn(pages, page), valuesOf);
  if (!left) return [];
  const { by, from, to } = left;
  const isToCurrent = to === by.sprintsNow?.current;
  const move = async () => {
    const given = left.rows.map(({ id }) => ({
      page: id,
      values: { [by.id]: inSprint(valuesOf(id)[by.id], from, to) },
    }));
    const failed = t("databases.failed.moveOpen");
    const answer = await setRows(queryClient, page.id, given, failed);
    if (!answer) return;
    const words = { count: given.length, sprint: nameOf(queryClient, to) };
    did(queryClient, t("databases.sprints.moved", words), answer.changes, { along: answer.along });
  };
  return [
    {
      label: t(isToCurrent ? "databases.sprints.moveToCurrent" : "databases.sprints.moveToNext", {
        count: left.rows.length,
      }),
      run: () => void move(),
    },
  ];
}
