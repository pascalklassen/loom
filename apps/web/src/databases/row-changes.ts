// What the person does to the rows of a Database: giving them values, and making one. Each
// is one act, which shows before the server has answered (ahead.ts).

import {
  insideOf,
  pageTitle,
  type BesidePage,
  type Page,
  type Property,
  type PropertyType,
  type StoredValue,
} from "@loom/contract";
import { isMirror, linksThrough, listIn, valueInWords, type GivenValues } from "@loom/databases";
import { t } from "@loom/language";
import { toast } from "@loom/ui/components/sonner";
import { MutationObserver, type QueryClient } from "@tanstack/react-query";
import { addMade } from "../live/live-query.ts";
import { pagesMoved } from "../pages/page-changes.ts";
import { pagesQuery } from "../pages/pages-query.ts";
import { orpc } from "../rpc/client.ts";
import type { Given } from "../tasks/open-tasks-query.ts";
import { rowGoes } from "../trash/deleting.ts";
import { aheadOf, type Changed } from "./ahead.ts";
import { atOnce, change, linkingIn, withRow, withRows } from "./database-query.ts";
import { opensNew } from "./new-rows.ts";
import { alongInWords, did } from "./ways-back.ts";

/** The change of a link's other side: what the rows that link hold then. */
const aheadThrough = (
  queryClient: QueryClient,
  { id, parentId }: Page,
  { mirrors, linksTo }: Property,
  value: StoredValue | null,
): Changed => ({
  databaseId: linksTo!,
  at: parentId!,
  apply: (known) => {
    const link = known.setup.properties.find((each) => each.id === mirrors);
    if (!link) return known;
    const held = new Map(known.rows.map(({ page, values }) => [page, values]));
    const rows = linksThrough(link, id, {
      before: linkingIn(queryClient, known, link.id, id),
      now: listIn(value),
      linksOf: (row) => listIn(held.get(row)?.[link.id]),
    });
    return withRows(rows)(known);
  },
});

/**
 * Gives a row a value, or with null empties it. `to` puts it beside another row in the
 * same act, as a card is that is dropped in another column of a board. False when that
 * failed, which it says.
 */
export const setValue = (
  queryClient: QueryClient,
  row: Page,
  property: Property,
  value: StoredValue | null,
  to?: BesidePage,
): Promise<boolean> =>
  setValues(queryClient, row, { [property.id]: value }, { property, value, to });

/** What was picked is picked again as fast as it is read, so only what was typed is said. */
const typedTypes: ReadonlySet<PropertyType> = new Set(["text", "number", "date", "web"]);

/** The same for several of its values in one act. When that failed it says so of the one `property`. */
export async function setValues(
  queryClient: QueryClient,
  row: Page,
  values: Record<string, StoredValue | null>,
  {
    property,
    value,
    to,
  }: { property: Property; value: StoredValue | null; to?: BesidePage | undefined },
): Promise<boolean> {
  const setting = new MutationObserver(
    queryClient,
    orpc.database.setValues.mutationOptions(atOnce),
  );
  const typed = value !== null && typedTypes.has(property.type);
  const shown: Changed = isMirror(property)
    ? aheadThrough(queryClient, row, property, value)
    : {
        databaseId: row.parentId!,
        apply: (known) => withRow(known, row.id, values),
        gives: [{ page: row.id, values }],
      };
  const answer = await aheadOf(
    queryClient,
    { ...shown, pages: to ? pagesMoved(queryClient, row.id, to) : [] },
    () => setting.mutate({ rows: [{ page: row.id, values, ...(to ? { to } : {}) }] }),
    t("databases.failed.value", { property: property.name, row: pageTitle(row) }),
    typed ? t("databases.failed.notKept", { value: valueInWords(property, value) }) : "",
  );
  const along = alongInWords(answer?.along);
  if (answer && along) did(queryClient, along, answer.changes);
  return answer !== null;
}

/** Gives several rows of a Database values in one act. Null when that failed, which it says. */
export async function setRows(
  queryClient: QueryClient,
  databaseId: string,
  rows: readonly Given[],
  failed: string,
): Promise<{ changes: number[]; along?: string[] | undefined } | null> {
  const setting = new MutationObserver(
    queryClient,
    orpc.database.setValues.mutationOptions(atOnce),
  );
  return aheadOf(
    queryClient,
    { databaseId, apply: withRows(rows), gives: rows },
    () => setting.mutate({ rows: [...rows] }),
    failed,
  );
}

/**
 * Makes a row of this title from a Template, or with null from none, that holds `values`
 * besides. It is on top of the others, or `under` one. Null when that failed, which it says. Where the row
 * shows nowhere, `says` has what a line with Undo says of it. One that opens from `opensFrom` goes
 * again if nothing is written in it (new-rows.ts).
 */
export async function makeRow(
  queryClient: QueryClient,
  database: Page,
  title: string,
  {
    template,
    values,
    under,
    says,
    opensFrom,
  }: {
    template: Page | null;
    values: GivenValues;
    /** The row it goes right under. */
    under?: string | undefined;
    says?: (row: Page) => string;
    /** What it was started with. */
    opensFrom?: HTMLElement;
  },
): Promise<Page | null> {
  const making = new MutationObserver(queryClient, orpc.page.create.mutationOptions(atOnce));
  return aheadOf(
    queryClient,
    {
      databaseId: database.id,
      back: (row) => rowGoes(queryClient, row),
      answered: (row, act) => {
        // The server's own word of what it holds may have come first.
        change(queryClient, database.id, (known) => {
          if (known.rows.some(({ page }) => page === row.id)) return known;
          const its = known.rows.find(({ page }) => page === template?.id)?.values;
          return withRow(known, row.id, { ...its, ...values });
        });
        addMade(queryClient, pagesQuery, row);
        if (opensFrom) opensNew(row, { act: act!, from: opensFrom });
        if (says) {
          const undo = { label: t("common.undo"), onClick: act!.undo };
          act!.saidBy(toast(says(row), { action: undo }));
        }
      },
    },
    () =>
      making.mutate({
        ...insideOf(database),
        title,
        from: template?.id ?? null,
        values,
        under,
        ...(opensFrom ? { draft: true } : {}),
      }),
    t("databases.failed.makeRow"),
  );
}
