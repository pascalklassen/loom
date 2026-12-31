// A Database, live from the server: how it is set up and what its rows hold, with
// what this window just changed shown before the server has answered. Which Pages
// are its rows, their titles and their order are in the list of Pages
// (`rowsIn`). What its Formulas give, and which rows link to its own, is worked out here
// whenever it is looked at, and never kept with what the server told. The other Databases those follow links to are
// followed as this one is, for as long as a Formula reads them. What the person changes
// about its Properties is in property-changes.ts, about its Views in view-changes.ts.
// Nothing here knows what day it is but by `useToday`.

import {
  applyListDelta,
  insideOf,
  isTemplate,
  pageTitle,
  type BesidePage,
  type DatabaseDelta,
  type DatabaseListed,
  type DatabaseSetup,
  type DatabaseSnapshot,
  type Day,
  type ListDelta,
  type Page,
  type Property,
  type PropertyType,
  type RowValues,
  type StoredValue,
} from "@loom/contract";
import {
  databasesRead,
  formulasAmong,
  isMirror,
  isReckoned,
  isStamp,
  linksThrough,
  linksToSprints,
  listIn,
  valueInWords,
  workedOut,
  type GivenValues,
  type NamedDatabase,
  type WorkedOut,
} from "@loom/databases";
import { momentsIn, t } from "@loom/language";
import { toast } from "@loom/ui/components/sonner";
import {
  MutationObserver,
  useQueries,
  useQuery,
  type QueryClient,
  type UseQueryResult,
} from "@tanstack/react-query";
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { create } from "zustand";
import { sayWithReason } from "../failure.ts";
import { addMade, liveQueryOptions, streamOf } from "../live/live-query.ts";
import { pagesQuery, showMoved, usePages } from "../pages/pages-query.ts";
import { client, orpc } from "../rpc/client.ts";
import { openTasksQuery, withStatus, type Given } from "../tasks/open-tasks-query.ts";
import { rowGoes } from "../trash/deleting.ts";
import { opensNew } from "./new-rows.ts";
import { shared } from "./shared.ts";
import { alongInWords, did, rememberChanges, remember, takeBack } from "./ways-back.ts";

export { alongInWords, did, takeBack } from "./ways-back.ts";

export const databaseQuery = (databaseId: string) =>
  liveQueryOptions<DatabaseSnapshot, DatabaseDelta>({
    queryKey: ["database", databaseId],
    open: (resumeFrom, signal) =>
      streamOf(client.database.subscribe({ databaseId }, { lastEventId: resumeFrom, signal })),
    apply: withDelta,
  });

/** How every Database is set up, those in the Trash too: a Formula can name any of them. */
export const databasesQuery = liveQueryOptions<DatabaseListed[], ListDelta<DatabaseListed>>({
  queryKey: ["database", "list"],
  open: (resumeFrom, signal) =>
    streamOf(client.database.list(undefined, { lastEventId: resumeFrom, signal })),
  apply: applyListDelta,
});

export const todayQuery = liveQueryOptions<Day, Day>({
  queryKey: ["system", "today"],
  open: (resumeFrom, signal) =>
    streamOf(client.system.today(undefined, { lastEventId: resumeFrom, signal })),
  apply: (_, day) => day,
});

/** The day it is where Loom runs; undefined until it is known. */
export const useToday = (): Day | undefined => useQuery(todayQuery).data;

export const timeZoneQuery = liveQueryOptions<string, string>({
  queryKey: ["system", "time-zone"],
  open: (resumeFrom, signal) =>
    streamOf(client.system.timeZone(undefined, { lastEventId: resumeFrom, signal })),
  apply: (_, timeZone) => timeZone,
});

/** Writes a moment by the clock where Loom runs; by this device's until that is known, which is nearly always the same. */
function useMoments(): (at: number) => string {
  const { data: timeZone } = useQuery(timeZoneQuery);
  return momentsOf(timeZone);
}

/** The same one for every View, so that what is worked out with it is shared. */
let moments: { timeZone: string | undefined; at: (at: number) => string } | undefined;
function momentsOf(timeZone: string | undefined): (at: number) => string {
  if (moments?.timeZone !== timeZone || !moments) moments = { timeZone, at: momentsIn(timeZone) };
  return moments.at;
}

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
  /** The Database the person is at, whose Ctrl+Z takes it back, where that is another one. */
  at?: string | undefined;
  /** Makes the change. Made to what has it already, it changes nothing. */
  apply: (known: DatabaseSnapshot) => DatabaseSnapshot;
  /** The values it gives rows, for the list of open Tasks. */
  gives?: readonly Given[];
  /** It makes rows besides, which go into the Trash as it is taken back. */
  makesRows?: boolean;
}
export const useAhead = create<{ changes: readonly Ahead[] }>(() => ({ changes: [] }));

/**
 * A Database with what each row holds, by Property, what its Formulas give for it, and which
 * rows link to it.
 */
export type OpenDatabase = WorkedOut<DatabaseSetup>;

/** With what this window changed in it that the server hasn't confirmed. */
const withAhead = shared(
  (data: DatabaseSnapshot, changes: readonly Ahead[], databaseId: string): DatabaseSnapshot =>
    changes
      .filter((each) => each.databaseId === databaseId)
      .reduce((so, { apply }) => apply(so), data),
);

/**
 * Whether something in it is worked out, as which sprint is the current one is: that can be
 * only once every Database is known.
 */
export const hasReckoned = ({ setup }: DatabaseSnapshot) =>
  setup.properties.some((each) => isReckoned(each) || linksToSprints(each));

/** Every other Database, by its title today, to read Formulas with; undefined until they are known. */
export function useOtherDatabases(databaseId: string): readonly NamedDatabase[] | undefined {
  const { data: listed } = useQuery(databasesQuery);
  const pages = usePages();
  return useMemo(
    () => (listed && pages ? othersThan(listed, pages, databaseId) : undefined),
    [listed, pages, databaseId],
  );
}

const othersThan = shared(function (
  listed: readonly DatabaseListed[],
  pages: readonly Page[],
  databaseId: string,
): NamedDatabase[] {
  const others = listed.filter(({ id }) => id !== databaseId);
  const ids = new Set(others.map(({ id }) => id));
  const there = new Map(pages.flatMap((page) => (ids.has(page.id) ? [[page.id, page]] : [])));
  return others.map((each) => {
    const page = there.get(each.id);
    return page
      ? { ...each, name: pageTitle(page), template: page.template }
      : { ...each, deleted: true };
  });
});

/** The Databases that what is worked out in this one is read from, itself among them. */
function readBy(own: NamedDatabase, others: readonly NamedDatabase[]): string[] {
  const formulas = formulasAmong([...others, own]);
  return own.properties.flatMap((property) => {
    if (property.deleted) return [];
    if (isMirror(property) || linksToSprints(property)) return property.linksTo ?? [];
    const formula = property.type === "formula" && formulas.of(property.id).formula;
    return formula ? databasesRead(formula) : [];
  });
}

/** Those a Database is followed with (`useDatabase`), by what is known of every one's setup. */
export function followedBy(
  databaseId: string,
  listed: readonly DatabaseListed[],
  pages: readonly Page[],
): string[] {
  const own = listed.find(({ id }) => id === databaseId);
  const page = pages.find(({ id }) => id === databaseId);
  if (!own || !page) return [];
  const named = { ...own, name: pageTitle(page), template: page.template };
  return readBy(named, othersThan(listed, pages, databaseId)).filter((id) => id !== databaseId);
}

type Followed = ReadonlyMap<string, DatabaseSnapshot>;
const noneYet: Followed = new Map();
const dataOf = (results: UseQueryResult<DatabaseSnapshot>[]) => results.map(({ data }) => data);
/** Formulas over more rows than these in all come once the rows of the View are painted. */
const quickly = 2000;

/** False until this has been painted, if it has to `wait` for that. */
function usePainted(wait: boolean): boolean {
  const [painted, setPainted] = useState(!wait);
  useEffect(() => {
    if (painted) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The frame is painted right after this, and before the timer.
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => setPainted(true));
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [painted]);
  return painted;
}

/** By the ids of the Databases, one after the other, and what is known of each. */
const followedAs = shared(
  (
    _first: DatabaseSnapshot,
    changes: readonly Ahead[],
    ids: string,
    ...known: (DatabaseSnapshot | undefined)[]
  ): Followed => {
    const each = ids.split(" ").map((id, index) => [id, known[index]] as const);
    return new Map(
      each.flatMap(([id, data]) => (data ? [[id, withAhead(data, changes, id)]] : [])),
    );
  },
);

/** What is known of these Databases. Where there is much of it, everything else shows first. */
function useFollowed(ids: readonly string[]): Followed {
  const known = useQueries({ queries: ids.map(databaseQuery), combine: dataOf });
  const { changes } = useAhead();
  const key = ids.join(" ");
  const followed = useMemo(() => {
    const first = known.find((data) => data !== undefined);
    return first ? followedAs(first, changes, key, ...known) : noneYet;
  }, [key, known, changes]);
  const rows = [...followed.values()].reduce((sum, each) => sum + each.rows.length, 0);
  const painted = usePainted(rows > quickly);
  return useDeferredValue(painted ? followed : noneYet);
}

const valuesIn = ({ rows }: DatabaseSnapshot) =>
  new Map(rows.map(({ page, values }) => [page, values]));

const readIn = shared(
  (
    { setup: { properties, titleName } }: DatabaseSnapshot,
    named: readonly NamedDatabase[],
    id: string,
    name: string,
    template: NamedDatabase["template"],
  ) => readBy({ id, name, template, properties, titleName }, named),
);

/** A Page can show many Views of one Database: its Formulas are worked out once for all of them. */
const openedAs = shared(
  (
    known: DatabaseSnapshot,
    databaseId: string,
    name: string,
    template: NamedDatabase["template"],
    named: readonly NamedDatabase[] | undefined,
    followed: Followed,
    pages: readonly Page[] | undefined,
    today: Day,
    momentAt: (at: number) => string,
  ): OpenDatabase => {
    const values = new Map([
      [databaseId, valuesIn(known)],
      ...[...followed].map(([id, each]) => [id, valuesIn(each)] as const),
    ]);
    return workedOut({
      id: databaseId,
      name,
      template,
      setup: known.setup,
      // The setup that what its rows hold belongs to, where they are read.
      others: (named ?? []).map((each) => {
        const setup = followed.get(each.id)?.setup;
        return setup ? { ...each, properties: setup.properties, titleName: setup.titleName } : each;
      }),
      valuesOf: (rowId, of) => values.get(of)?.get(rowId) ?? {},
      isThere: (id) => values.has(id),
      pages: () => pages ?? [],
      today,
      momentAt,
    });
  },
);

/**
 * A Database as this window shows it; undefined until it is known, and what day it is.
 * What is worked out from another one waits (`waits`) until that is known as well. A line
 * that isn't kept yet can read others besides: `alsoReads`.
 */
export function useDatabase(
  databaseId: string,
  alsoReads: readonly string[] = [],
): OpenDatabase | undefined {
  const { data } = useQuery(databaseQuery(databaseId));
  const { changes } = useAhead();
  const today = useToday();
  const momentAt = useMoments();
  const pages = usePages();
  const named = useOtherDatabases(databaseId);
  const known = useMemo(
    () => data && withAhead(data, changes, databaseId),
    [data, changes, databaseId],
  );
  const name = useMemo(() => {
    const own = pages?.find(({ id }) => id === databaseId);
    return own ? pageTitle(own) : "";
  }, [pages, databaseId]);
  const template = pages?.find(({ id }) => id === databaseId)?.template;
  const reads = useMemo(
    () =>
      known && named && hasReckoned(known) ? readIn(known, named, databaseId, name, template) : [],
    [known, named, name, template, databaseId],
  );
  const followed = useFollowed(
    [...new Set([...reads, ...alsoReads])].filter((id) => id !== databaseId),
  );
  return useMemo(() => {
    if (!known || !today) return undefined;
    if (hasReckoned(known) && !(named && pages)) return undefined;
    if (known.setup.properties.some(isStamp) && !pages) return undefined;
    return openedAs(known, databaseId, name, template, named, followed, pages, today, momentAt);
  }, [known, named, name, template, followed, pages, today, momentAt, databaseId]);
}

/**
 * A Database as this window shows it right now, with what was changed and isn't answered
 * yet: for what waited for something to be made.
 */
export function databaseNow(
  queryClient: QueryClient,
  databaseId: string,
): DatabaseSnapshot | undefined {
  const known = queryClient.getQueryData(databaseQuery(databaseId).queryKey);
  return known && withAhead(known, useAhead.getState().changes, databaseId);
}

/** The same, live, without what its Formulas give: for what looks at one row. */
export function useDatabaseNow(databaseId: string): DatabaseSnapshot | undefined {
  const { data } = useQuery(databaseQuery(databaseId));
  const { changes } = useAhead();
  return useMemo(() => data && withAhead(data, changes, databaseId), [data, changes, databaseId]);
}

/** What a row holds for a Property right now, or which rows link to it where that is the other side. */
export function valueNow(
  queryClient: QueryClient,
  { id, parentId }: Page,
  property: Property,
): StoredValue | undefined {
  if (isMirror(property)) {
    const home = databaseNow(queryClient, property.linksTo!);
    return home && linkingIn(queryClient, home, property.mirrors!, id);
  }
  const rows = databaseNow(queryClient, parentId!)?.rows;
  return rows?.find(({ page }) => page === id)?.values[property.id];
}

/** The rows of a Database that link to a Page by one of its Properties. A Template is no row. */
function linkingIn(
  queryClient: QueryClient,
  { rows }: DatabaseSnapshot,
  propertyId: string,
  to: string,
): string[] {
  const linking = rows.filter(({ values }) => listIn(values[propertyId]).includes(to));
  const pages = linking.length > 0 ? queryClient.getQueryData(pagesQuery.queryKey) : [];
  const templates = new Set(pages?.filter(isTemplate).map(({ id }) => id));
  return linking.map(({ page }) => page).filter((page) => !templates.has(page));
}

/** The change of a link's other side: what the rows that link hold then. */
const aheadThrough = (
  queryClient: QueryClient,
  { id, parentId }: Page,
  { mirrors, linksTo }: Property,
  value: StoredValue | null,
): Ahead => ({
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
 * it is taken back, and the person is told. The way back from what its answer says it
 * changed is remembered for Ctrl+Z.
 */
export async function aheadOf<Answer>(
  queryClient: QueryClient,
  ahead: Ahead,
  call: () => Promise<Answer>,
  /** What to say when it fails: "Couldn't …". */
  failed: string,
  /** What the person loses with it, for them to type again. */
  lost = "",
): Promise<Answer | null> {
  useAhead.setState(({ changes }) => ({ changes: [...changes, ahead] }));
  const over = () =>
    useAhead.setState(({ changes }) => ({ changes: changes.filter((each) => each !== ahead) }));
  const calling = call();
  rememberChanges(queryClient, ahead.at ?? ahead.databaseId, calling, {
    withPages: ahead.makesRows ?? false,
  });
  let answer: Answer;
  try {
    answer = await calling;
  } catch (error) {
    over();
    sayWithReason(failed, error, { before: lost });
    return null;
  }
  change(queryClient, ahead.databaseId, ahead.apply);
  const { gives } = ahead;
  if (gives) {
    queryClient.setQueryData(
      openTasksQuery.queryKey,
      (list) => list && gives.reduce(withStatus, list),
    );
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
export const setValue = (
  queryClient: QueryClient,
  row: Page,
  property: Property,
  value: StoredValue | null,
  to?: BesidePage,
): Promise<boolean> =>
  setValues(queryClient, row, { [property.id]: value }, { property, value, to });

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
  // What was picked is picked again as fast as it is read here.
  const typed = value !== null && typedTypes.has(property.type);
  const putBack = to && showMoved(queryClient, row.id, to);
  const answer = await aheadOf(
    queryClient,
    isMirror(property)
      ? aheadThrough(queryClient, row, property, value)
      : {
          databaseId: row.parentId!,
          apply: (known) => withRow(known, row.id, values),
          gives: [{ page: row.id, values }],
        },
    () => setting.mutate({ rows: [{ page: row.id, values, ...(to ? { to } : {}) }] }),
    t("databases.failed.value", { property: property.name, row: pageTitle(row) }),
    typed ? t("databases.failed.notKept", { value: valueInWords(property, value) }) : "",
  );
  if (!answer) putBack?.();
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
): Promise<{ changes: number[] } | null> {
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

/** Has several rows hold these values besides those they have. */
export const withRows =
  (rows: readonly Given[]) =>
  (known: DatabaseSnapshot): DatabaseSnapshot => {
    const held = new Map(known.rows.map(({ page, values }) => [page, values]));
    const now = rows.map(({ page, values }) => ({
      page,
      values: withValues(held.get(page), values),
    }));
    return withDelta(known, { rows: now });
  };

const typedTypes: ReadonlySet<PropertyType> = new Set(["text", "number", "date", "web"]);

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
  const call = making.mutate({
    ...insideOf(database),
    title,
    from: template?.id ?? null,
    values,
    under,
    ...(opensFrom ? { draft: true } : {}),
  });
  const act = remember(
    queryClient,
    database.id,
    call.then(
      (row) => rowGoes(queryClient, row),
      () => null,
    ),
  );
  try {
    const row = await call;
    // The server's own word of what it holds may have come first.
    change(queryClient, database.id, (known) => {
      if (known.rows.some(({ page }) => page === row.id)) return known;
      const its = known.rows.find(({ page }) => page === template?.id)?.values;
      return withRow(known, row.id, { ...its, ...values });
    });
    addMade(queryClient, pagesQuery, row);
    // The cache tells its readers a moment later, each by itself. What the row holds is
    // read again now, or a card would first stand among those without a value.
    useAhead.setState(({ changes }) => ({ changes: [...changes] }));
    if (opensFrom) opensNew(row, { act, from: opensFrom });
    if (says)
      act.saidBy(toast(says(row), { action: { label: t("common.undo"), onClick: act.undo } }));
    return row;
  } catch (error) {
    sayWithReason(t("databases.failed.makeRow"), error);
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
    sayWithReason(t("databases.failed.make"), error);
    return;
  }
  showAs(queryClient, page.id, true);
  toast(t("databases.done.made"), {
    action: {
      label: t("common.undo"),
      onClick: () => void takeBackMaking(queryClient, page.id, changes),
    },
  });
}

async function takeBackMaking(
  queryClient: QueryClient,
  pageId: string,
  changes: number[],
): Promise<void> {
  const back = await takeBack(queryClient, changes);
  if (back === null) return;
  if (back) showAs(queryClient, pageId, false);
  else toast(t("databases.done.stays"), { description: t("databases.done.staysWhy") });
}

const showAs = (queryClient: QueryClient, pageId: string, database: boolean) =>
  queryClient.setQueryData<Page[]>(pagesQuery.queryKey, (pages) =>
    pages?.map((page) => (page.id === pageId ? { ...page, database } : page)),
  );
