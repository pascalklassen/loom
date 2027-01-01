// A Button of a row: what a press would do now, as this window knows the row, and the
// press itself. It shows at once; the server works it out again by its own clock, and
// what that gives is what stays. A line says what was set and offers Undo.

import {
  pageTitle,
  type DatabaseSnapshot,
  type Day,
  type Page,
  type Property,
  type StoredValue,
} from "@loom/contract";
import { pressOf, setInWords, setsInWords, type Press } from "@loom/databases";
import { t } from "@loom/language";
import { MutationObserver, type QueryClient } from "@tanstack/react-query";
import { nameOfLinked, linkableNow } from "../pages/linked.ts";
import { pagesQuery, usePages } from "../pages/pages-query.ts";
import { orpc } from "../rpc/client.ts";
import { aheadOf } from "./ahead.ts";
import {
  alongInWords,
  atOnce,
  databaseNow,
  did,
  todayQuery,
  useDatabaseNow,
  useToday,
  withRow,
} from "./database-query.ts";

/** What there is to know for a press. */
interface Known {
  database: DatabaseSnapshot | undefined;
  pages: readonly Page[] | undefined;
  today: Day | undefined;
}

/** What a press would do; null until all of that is known. */
function pressIn({ database, pages, today }: Known, row: Page, button: Property): Press | null {
  if (!database || !pages || !today) return null;
  return pressOf(database.setup, button, {
    values: database.rows.find(({ page }) => page === row.id)?.values ?? {},
    today,
    homeOf: (id) => pages.find((page) => page.id === id)?.parentId,
  });
}

export function usePress(row: Page, button: Property): Press | null {
  const database = useDatabaseNow(row.parentId!);
  const pages = usePages();
  const today = useToday();
  return pressIn({ database, pages, today }, row, button);
}

/**
 * Has the row hold all that the Button sets. `pressed` hears at once which values that
 * changes: a card may go to another column by it.
 */
export async function pressButton(
  queryClient: QueryClient,
  row: Page,
  button: Property,
  pressed?: (values: Record<string, StoredValue | null>) => void,
): Promise<void> {
  const now: Known = {
    database: databaseNow(queryClient, row.parentId!),
    pages: queryClient.getQueryData(pagesQuery.queryKey),
    today: queryClient.getQueryData(todayQuery.queryKey),
  };
  const press = pressIn(now, row, button);
  if (press?.is !== "ready") return;
  let { values } = press;
  const pressing = new MutationObserver(queryClient, orpc.database.press.mutationOptions(atOnce));
  const answering = aheadOf(
    queryClient,
    {
      databaseId: row.parentId!,
      apply: (known) => withRow(known, row.id, values),
      gives: [{ page: row.id, values }],
    },
    async () => {
      const answer = await pressing.mutate({ page: row.id, propertyId: button.id });
      ({ values } = answer);
      return answer;
    },
    t("databases.failed.press", { button: button.name, row: pageTitle(row) }),
  );
  pressed?.(values);
  const answer = await answering;
  if (!answer || answer.changes.length === 0) return;
  const { properties } = databaseNow(queryClient, row.parentId!)!.setup;
  const linkable = linkableNow(queryClient);
  const titleOf = (id: string) => nameOfLinked({ kind: "page", id }, linkable);
  const words = properties.flatMap((property) => {
    const to = answer.values[property.id];
    return to === undefined ? [] : [setInWords(property, to, { titleOf, today: now.today! })];
  });
  const said = t("databases.done.pressed", { sets: setsInWords(words) });
  const along = alongInWords(answer.along);
  did(queryClient, along ? `${said} ${along}` : said, answer.changes);
}
