// Which Date of a Database says when its Tasks are due, or which Formula that gives one:
// the person picks it in that column, or in the "…" of a View. Offered where rows are
// Tasks, as "All tasks" lists no others, and wherever one is marked already.

import type { DatabaseSetup, Property } from "@loom/contract";
import { dueDateOf, plansDays, propertiesOf, statusOf } from "@loom/databases";
import { t } from "@loom/language";
import { MutationObserver, type QueryClient } from "@tanstack/react-query";
import { orpc } from "../rpc/client.ts";
import type { MenuOfChoices, TreeMenuItem } from "../shell/tree-menu.tsx";
import { aheadOf } from "./ahead.ts";
import { atOnce, did } from "./database-query.ts";

interface Where {
  databaseId: string;
  setup: DatabaseSetup;
}

const isOffered = (setup: DatabaseSetup) =>
  statusOf(setup) !== undefined || dueDateOf(setup) !== undefined;

/** For the menu of a column of days; nothing for any other. */
export function dueDateItems(
  queryClient: QueryClient,
  { databaseId, setup }: Where,
  property: Property,
): TreeMenuItem[] {
  if (!plansDays(property) || !isOffered(setup)) return [];
  const isMarked = dueDateOf(setup)?.id === property.id;
  return [
    {
      label: t("databases.dueDate"),
      separated: true,
      picked: isMarked,
      run: () => void setDueDate(queryClient, { databaseId, setup }, isMarked ? null : property),
    },
  ];
}

/** For the "…" of a View: every Date, and none of them. */
export function dueDateChoices(queryClient: QueryClient, where: Where): MenuOfChoices[] {
  const { setup } = where;
  const dates = propertiesOf(setup).filter(plansDays);
  if (dates.length === 0 || !isOffered(setup)) return [];
  const marked = dueDateOf(setup);
  return [
    {
      label: t("databases.dueDate"),
      choices: [...dates, null].map((date) => ({
        label: date?.name ?? t("common.none"),
        picked: date?.id === marked?.id,
        run: () => void setDueDate(queryClient, where, date),
      })),
    },
  ];
}

/** Marks a Date, or with null none; a line says so and offers Undo, as little else shows it. */
async function setDueDate(
  queryClient: QueryClient,
  { databaseId, setup }: Where,
  date: Property | null,
): Promise<void> {
  const before = dueDateOf(setup);
  if (date?.id === before?.id) return;
  const marking = new MutationObserver(
    queryClient,
    orpc.database.setDueDate.mutationOptions(atOnce),
  );
  const answer = await aheadOf(
    queryClient,
    {
      databaseId,
      apply: (known) => {
        const { dueDate: _was, ...others } = known.setup;
        return { ...known, setup: date ? { ...others, dueDate: date.id } : others };
      },
    },
    () => marking.mutate({ databaseId, propertyId: date?.id ?? null }),
    date
      ? t("databases.failed.dueDate", { name: date.name })
      : t("databases.failed.noDueDate", { name: before!.name }),
  );
  if (!answer) return;
  did(
    queryClient,
    date
      ? t("databases.done.dueDate", { name: date.name })
      : t("databases.done.noDueDate", { name: before!.name }),
    answer.changes,
  );
}
