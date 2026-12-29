// A Database, live from the server: how it is set up and what its rows hold, with
// what this window just changed shown before the server has answered. Which Pages
// are its rows, their titles and their order are in the list of Pages
// (`rowsIn`). What the person changes about its Properties is in property-changes.ts,
// about its Views in view-changes.ts.
// Nothing here knows what day it is but by `useToday`.

import {
  insideOf,
  pageTitle,
  type BesidePage,
  type DatabaseDelta,
  type DatabaseSetup,
  type DatabaseSnapshot,
  type LeftAlone,
  type Day,
  type Page,
  type Property,
  type PropertyType,
  type RowValues,
  type StoredValue,
} from "@loom/contract";
import { valueInWords } from "@loom/databases";
import { toast } from "@loom/ui/components/sonner";
import { MutationObserver, useQuery, type QueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { create } from "zustand";
import { addMade, liveQueryOptions, streamOf } from "../live/live-query.ts";
import { pagesQuery, showMoved } from "../pages/pages-query.ts";
import { client, orpc } from "../rpc/client.ts";
import { whyFailed } from "../rpc/connection.ts";
import { openTasksQuery, withStatus, type Given } from "../tasks/open-tasks-query.ts";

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
export function withDelta(
  { setup, rows }: DatabaseSnapshot,
  delta: DatabaseDelta,
): DatabaseSnapshot {
  const changed = new Set(delta.rows?.map(({ page }) => page));
  return {
    setup: delta.setup ?? setup,
    rows: delta.rows ? [...rows.filter(({ page }) => !changed.has(page)), ...delta.rows] : rows,
  };
}

/** Without a connection a call fails now, and doesn't wait for one without a word. */
export const atOnce = { networkMode: "always" } as const;

/** What this window changed and the server hasn't confirmed. */
interface Ahead {
  databaseId: string;
  /** Makes the change. Made to what has it already, it changes nothing. */
  apply: (known: DatabaseSnapshot) => DatabaseSnapshot;
  /** The values it gives a row, for the list of open Tasks. */
  gives?: Given;
}
export const useAhead = create<{ changes: readonly Ahead[] }>(() => ({ changes: [] }));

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
    const { setup, rows } = changes
      .filter((each) => each.databaseId === databaseId)
      .reduce((known, { apply }) => apply(known), data);
    const values = new Map(rows.map(({ page, values: held }) => [page, held]));
    return { setup, valuesOf: (rowId) => values.get(rowId) ?? {} };
  }, [data, changes, databaseId]);
}

/**
 * What a row holds for a Property as this window shows it right now, with what was
 * picked and isn't answered yet: for a value that waited for something to be made.
 */
export function valueNow(
  queryClient: QueryClient,
  { id, parentId }: Page,
  property: Property,
): StoredValue | undefined {
  const known = queryClient.getQueryData(databaseQuery(parentId!).queryKey);
  const shown = useAhead
    .getState()
    .changes.filter(({ databaseId }) => databaseId === parentId)
    .reduce((now, { apply }) => now && apply(now), known);
  return shown?.rows.find(({ page }) => page === id)?.values[property.id];
}

/** An empty one isn't there. */
function withValues(held: RowValues = {}, given: Record<string, StoredValue | null>): RowValues {
  const all = Object.entries({ ...held, ...given });
  return Object.fromEntries(
    all.filter((entry): entry is [string, StoredValue] => entry[1] !== null && entry[1] !== false),
  );
}

/** A row that holds these values besides those it has. */
export const withRow = (
  known: DatabaseSnapshot,
  page: string,
  given: Record<string, StoredValue | null>,
): DatabaseSnapshot => {
  const held = known.rows.find((row) => row.page === page)?.values;
  return withDelta(known, { rows: [{ page, values: withValues(held, given) }] });
};

/** A Property that was changed. */
export const withProperty = (
  known: DatabaseSnapshot,
  id: string,
  next: (property: Property) => Property,
): DatabaseSnapshot => ({
  ...known,
  setup: {
    ...known.setup,
    properties: known.setup.properties.map((each) => (each.id === id ? next(each) : each)),
  },
});

/**
 * Shows a change while its call is on the way. The server's own word of it may come
 * after the answer, so the change goes into what is known then; when the call fails
 * it is taken back, and the person is told.
 */
export async function aheadOf<Answer>(
  queryClient: QueryClient,
  ahead: Ahead,
  call: () => Promise<Answer>,
  attempt: string,
  /** What the person loses with it, for them to type again. */
  lost = "",
): Promise<Answer | null> {
  useAhead.setState(({ changes }) => ({ changes: [...changes, ahead] }));
  const over = () =>
    useAhead.setState(({ changes }) => ({ changes: changes.filter((each) => each !== ahead) }));
  let answer: Answer;
  try {
    answer = await call();
  } catch (error) {
    over();
    toast.error(`Couldn't ${attempt}`, { description: `${lost}${whyFailed(error)}` });
    return null;
  }
  change(queryClient, ahead.databaseId, ahead.apply);
  const { gives } = ahead;
  if (gives) {
    queryClient.setQueryData(openTasksQuery.queryKey, (list) => list && withStatus(list, gives));
  }
  over();
  return answer;
}

export const change = (
  queryClient: QueryClient,
  databaseId: string,
  next: (known: DatabaseSnapshot) => DatabaseSnapshot,
) =>
  queryClient.setQueryData<DatabaseSnapshot>(
    databaseQuery(databaseId).queryKey,
    (known) => known && next(known),
  );

/**
 * Gives a row a value, or with null empties it. `to` puts it beside another row in the
 * same act, as a card is that is dropped in another column of a board. False when that
 * failed, which it says.
 */
export async function setValue(
  queryClient: QueryClient,
  row: Page,
  property: Property,
  value: StoredValue | null,
  to?: BesidePage,
): Promise<boolean> {
  const values = { [property.id]: value };
  const setting = new MutationObserver(
    queryClient,
    orpc.database.setValues.mutationOptions(atOnce),
  );
  // What was picked is picked again as fast as it is read here.
  const typed = value !== null && typedTypes.has(property.type);
  const putBack = to && showMoved(queryClient, row.id, to);
  const answer = await aheadOf(
    queryClient,
    {
      databaseId: row.parentId!,
      apply: (known) => withRow(known, row.id, values),
      gives: { page: row.id, values },
    },
    () => setting.mutate({ rows: [{ page: row.id, values, ...(to ? { to } : {}) }] }),
    `change ${property.name} of “${pageTitle(row)}”`,
    typed ? `“${valueInWords(property, value)}” wasn't kept. ` : "",
  );
  if (!answer) putBack?.();
  return answer !== null;
}
const typedTypes: ReadonlySet<PropertyType> = new Set(["text", "number", "date", "web"]);

/** Makes a row of this title that holds `values`, on top of the others. Null when that failed, which it says. */
export async function makeRow(
  queryClient: QueryClient,
  database: Page,
  title: string,
  values: RowValues,
): Promise<Page | null> {
  const making = new MutationObserver(queryClient, orpc.page.create.mutationOptions(atOnce));
  try {
    const row = await making.mutate({ ...insideOf(database), title, values });
    // The server's own word of what it holds may have come first.
    change(queryClient, database.id, (known) =>
      known.rows.some(({ page }) => page === row.id) ? known : withRow(known, row.id, values),
    );
    addMade(queryClient, pagesQuery, row);
    // The cache tells its readers a moment later, each by itself. What the row holds is
    // read again now, or a card would first stand among those without a value.
    useAhead.setState(({ changes }) => ({ changes: [...changes] }));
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
  const back = await takeBack(queryClient, changes);
  if (back === null) return;
  if (back.length === 0) showAs(queryClient, pageId, false);
  else toast("It stays a Database", { description: "It has Properties by now." });
}

/**
 * Takes back what an act changed, for the "Undo" of its line. Answers with what of it
 * stays, as it was changed again since; null when it failed, which it says.
 */
export async function takeBack(
  queryClient: QueryClient,
  changes: number[],
): Promise<LeftAlone[] | null> {
  const taking = new MutationObserver(queryClient, orpc.database.takeBack.mutationOptions(atOnce));
  try {
    const { left } = await taking.mutate({ changes });
    return left.flatMap((each) => each.left);
  } catch (error) {
    toast.error("Couldn't undo it", { description: whyFailed(error) });
    return null;
  }
}

/** Says what an act did, with its Undo. */
export function did(queryClient: QueryClient, words: string, changes: number[]): void {
  const undo = async () => {
    const left = (await takeBack(queryClient, changes)) ?? [];
    const renamed = left.find((each) => each.what === "renamed");
    if (renamed) {
      toast(`${renamed.name} is back as ${renamed.now}`, {
        description: "Another one has its name by now.",
      });
    }
    if (left.some((each) => each.what !== "renamed")) {
      toast("Not all of it is undone", { description: "Some of it was changed again since." });
    }
  };
  toast(words, { action: { label: "Undo", onClick: () => void undo() } });
}

const showAs = (queryClient: QueryClient, pageId: string, database: boolean) =>
  queryClient.setQueryData<Page[]>(pagesQuery.queryKey, (pages) =>
    pages?.map((page) => (page.id === pageId ? { ...page, database } : page)),
  );
