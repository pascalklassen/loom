// A Database, live from the server: how it is set up and what its rows hold, with
// what this window just changed shown before the server has answered. Which Pages
// are its rows, their titles and their order are in the list of Pages
// (`rowsIn`). Nothing here knows what day it is but by `useToday`.

import {
  insideOf,
  pageTitle,
  type DatabaseDelta,
  type DatabaseSetup,
  type DatabaseSnapshot,
  type Day,
  type Page,
  type Property,
  type PropertyType,
  type RowValues,
  type StoredValue,
  type View,
} from "@loom/contract";
import { valueInWords } from "@loom/databases";
import { toast } from "@loom/ui/components/sonner";
import { MutationObserver, useQuery, type QueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { create } from "zustand";
import { addMade, liveQueryOptions, streamOf } from "../live/live-query.ts";
import { pagesQuery } from "../pages/pages-query.ts";
import { client, orpc } from "../rpc/client.ts";
import { whyFailed } from "../rpc/connection.ts";

export const databaseQuery = (databaseId: string) =>
  liveQueryOptions<DatabaseSnapshot, DatabaseDelta>({
    queryKey: ["database", databaseId],
    open: (resumeFrom, signal) =>
      streamOf(client.database.subscribe({ databaseId }, { lastEventId: resumeFrom, signal })),
    apply: withDelta,
  });

export const todayQuery = liveQueryOptions<Day, Day>({
  queryKey: ["system", "today"],
  open: (resumeFrom, signal) =>
    streamOf(client.system.today(undefined, { lastEventId: resumeFrom, signal })),
  apply: (_, day) => day,
});

/** The day it is where Loom runs; undefined until it is known. */
export const useToday = (): Day | undefined => useQuery(todayQuery).data;

/** A Database after one act: the setup is replaced, and what the rows it names hold. */
function withDelta({ setup, rows }: DatabaseSnapshot, delta: DatabaseDelta): DatabaseSnapshot {
  const changed = new Set(delta.rows?.map(({ page }) => page));
  return {
    setup: delta.setup ?? setup,
    rows: delta.rows ? [...rows.filter(({ page }) => !changed.has(page)), ...delta.rows] : rows,
  };
}

/** Without a connection a call fails now, and doesn't wait for one without a word. */
const atOnce = { networkMode: "always" } as const;

/** What this window changed and the server hasn't confirmed. */
interface Ahead {
  databaseId: string;
  /** One row's new values. */
  row?: { page: string; values: Record<string, StoredValue | null> };
  /** A Property's new name. */
  renamed?: { id: string; name: string };
}
const useAhead = create<{ changes: readonly Ahead[] }>(() => ({ changes: [] }));

export interface OpenDatabase {
  setup: DatabaseSetup;
  /** What a row holds, by Property. */
  valuesOf: (rowId: string) => RowValues;
}

/** A Database as this window shows it; undefined until it is known. */
export function useDatabase(databaseId: string): OpenDatabase | undefined {
  const { data } = useQuery(databaseQuery(databaseId));
  const { changes } = useAhead();
  return useMemo(() => {
    if (!data) return undefined;
    const values = new Map(data.rows.map(({ page, values: held }) => [page, held]));
    let { setup } = data;
    for (const { row, renamed } of changes.filter((each) => each.databaseId === databaseId)) {
      if (row) values.set(row.page, withValues(values.get(row.page), row.values));
      if (renamed) setup = withName(setup, renamed);
    }
    return { setup, valuesOf: (rowId) => values.get(rowId) ?? {} };
  }, [data, changes, databaseId]);
}

/** An empty one isn't there. */
function withValues(held: RowValues = {}, given: Record<string, StoredValue | null>): RowValues {
  const all = Object.entries({ ...held, ...given });
  return Object.fromEntries(
    all.filter((entry): entry is [string, StoredValue] => entry[1] !== null && entry[1] !== false),
  );
}

const withName = (setup: DatabaseSetup, { id, name }: { id: string; name: string }) => ({
  ...setup,
  properties: setup.properties.map((each) => (each.id === id ? { ...each, name } : each)),
});

/**
 * Shows a change while its call is on the way. The server's own word of it may come
 * after the answer, so the change goes into what is known then; when the call fails
 * it is taken back, and the person is told.
 */
async function aheadOf(
  queryClient: QueryClient,
  ahead: Ahead,
  call: () => Promise<unknown>,
  attempt: string,
  /** What the person loses with it, for them to type again. */
  lost = "",
): Promise<void> {
  useAhead.setState(({ changes }) => ({ changes: [...changes, ahead] }));
  const over = () =>
    useAhead.setState(({ changes }) => ({ changes: changes.filter((each) => each !== ahead) }));
  try {
    await call();
  } catch (error) {
    over();
    toast.error(`Couldn't ${attempt}`, { description: `${lost}${whyFailed(error)}` });
    return;
  }
  const { databaseId, row, renamed } = ahead;
  change(queryClient, databaseId, (known) => ({
    setup: renamed ? withName(known.setup, renamed) : known.setup,
    rows: row
      ? withDelta(known, {
          rows: [
            {
              page: row.page,
              values: withValues(
                known.rows.find(({ page }) => page === row.page)?.values,
                row.values,
              ),
            },
          ],
        }).rows
      : known.rows,
  }));
  over();
}

const change = (
  queryClient: QueryClient,
  databaseId: string,
  next: (known: DatabaseSnapshot) => DatabaseSnapshot,
) =>
  queryClient.setQueryData<DatabaseSnapshot>(
    databaseQuery(databaseId).queryKey,
    (known) => known && next(known),
  );

/** Gives a row a value, or with null empties it. */
export function setValue(
  queryClient: QueryClient,
  row: Page,
  property: Property,
  value: StoredValue | null,
): Promise<void> {
  const values = { [property.id]: value };
  const setting = new MutationObserver(
    queryClient,
    orpc.database.setValues.mutationOptions(atOnce),
  );
  return aheadOf(
    queryClient,
    { databaseId: row.parentId!, row: { page: row.id, values } },
    () => setting.mutate({ rows: [{ page: row.id, values }] }),
    `change ${property.name} of “${pageTitle(row)}”`,
    value === null || value === true ? "" : `“${valueInWords(property, value)}” wasn't kept. `,
  );
}

export function renameProperty(
  queryClient: QueryClient,
  databaseId: string,
  property: Property,
  name: string,
): Promise<void> {
  const renaming = new MutationObserver(
    queryClient,
    orpc.database.changeProperty.mutationOptions(atOnce),
  );
  return aheadOf(
    queryClient,
    { databaseId, renamed: { id: property.id, name } },
    () => renaming.mutate({ databaseId, propertyId: property.id, name }),
    `rename ${property.name}`,
  );
}

/** Adds a Property, which shows in `view`, if there is one. Null when that failed, which it says. */
export async function addProperty(
  queryClient: QueryClient,
  databaseId: string,
  { name, type, view }: { name: string; type: PropertyType; view: View | undefined },
): Promise<Property | null> {
  const adding = new MutationObserver(
    queryClient,
    orpc.database.addProperty.mutationOptions(atOnce),
  );
  let property: Property;
  try {
    ({ property } = await adding.mutate({
      databaseId,
      type,
      ...(name.trim() ? { name: name.trim() } : {}),
      ...(view ? { view: view.id } : {}),
    }));
  } catch (error) {
    toast.error("Couldn't add the Property", { description: whyFailed(error) });
    return null;
  }
  // The server's own word of it may have come first.
  change(queryClient, databaseId, ({ setup, rows }) => ({
    setup: setup.properties.some(({ id }) => id === property.id)
      ? setup
      : {
          properties: [...setup.properties, property],
          views: setup.views.map((each) =>
            each.id === view?.id ? { ...each, shown: [...each.shown, property.id] } : each,
          ),
        },
    rows,
  }));
  return property;
}

/** Makes a row of this title, on top of the others. Null when that failed, which it says. */
export async function makeRow(
  queryClient: QueryClient,
  database: Page,
  title: string,
): Promise<Page | null> {
  const making = new MutationObserver(queryClient, orpc.page.create.mutationOptions(atOnce));
  try {
    const row = await making.mutate({ ...insideOf(database), title });
    addMade(queryClient, pagesQuery, row);
    return row;
  } catch (error) {
    toast.error("Couldn't make the row", { description: whyFailed(error) });
    return null;
  }
}

/** Turns a Page without text into a Database; a line says so and offers Undo. */
export async function makeDatabase(queryClient: QueryClient, page: Page): Promise<void> {
  const making = new MutationObserver(queryClient, orpc.database.make.mutationOptions(atOnce));
  let changes: number[];
  try {
    ({ changes } = await making.mutate({ pageId: page.id }));
  } catch (error) {
    toast.error("Couldn't make it a Database", { description: whyFailed(error) });
    return;
  }
  showAs(queryClient, page.id, true);
  toast("This Page is a Database now.", {
    action: { label: "Undo", onClick: () => void takeBackMaking(queryClient, page.id, changes) },
  });
}

async function takeBackMaking(
  queryClient: QueryClient,
  pageId: string,
  changes: number[],
): Promise<void> {
  const taking = new MutationObserver(queryClient, orpc.database.takeBack.mutationOptions(atOnce));
  try {
    const { left } = await taking.mutate({ changes });
    if (left.length > 0) {
      toast("It stays a Database", { description: "It has Properties by now." });
      return;
    }
  } catch (error) {
    toast.error("Couldn't undo it", { description: whyFailed(error) });
    return;
  }
  showAs(queryClient, pageId, false);
}

const showAs = (queryClient: QueryClient, pageId: string, database: boolean) =>
  queryClient.setQueryData<Page[]>(pagesQuery.queryKey, (pages) =>
    pages?.map((page) => (page.id === pageId ? { ...page, database } : page)),
  );
