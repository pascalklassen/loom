// What the server answers in the stories to what changes a Database's Properties, by
// the rules it goes by itself, and the way back from it.

import {
  pageTitle,
  type DatabaseListed,
  type DatabaseSnapshot,
  type Property,
  type PropertyFit,
  type PropertyType,
  type TrashEntry,
  type TypeBefore,
} from "@loom/contract";
import {
  anotherType,
  converted,
  fitOf,
  formulasAmong,
  kindAgain,
  kindOf,
  pressOf,
  settled,
  typeName,
  type NamedDatabase,
} from "@loom/databases";
import type { QueryClient, QueryKey } from "@tanstack/react-query";
import { typeBeforeQuery } from "../src/databases/broken-formula.tsx";
import { databaseQuery, databasesQuery, withProperty } from "../src/databases/database-query.ts";
import { storyDay } from "../src/databases/database-samples.ts";
import { SamplePageServers } from "../src/pages/page-samples.ts";
import { pagesQuery } from "../src/pages/pages-query.ts";
import { trashQuery } from "../src/trash/trash-query.ts";

/** The list of Databases hears of it as well: Formulas of the others go by that. */
const setIn = (
  client: QueryClient,
  databaseId: string,
  next: (known: DatabaseSnapshot) => DatabaseSnapshot,
) => {
  const now = client.setQueryData<DatabaseSnapshot>(
    databaseQuery(databaseId).queryKey,
    (known) => known && next(known),
  );
  if (!now) return;
  client.setQueryData<DatabaseListed[]>(databasesQuery.queryKey, (listed) =>
    listed?.map((each) =>
      each.id === databaseId ? { ...each, properties: now.setup.properties } : each,
    ),
  );
};

/** What a Property was before it got another type, which the server has from its changes. */
const kindsBefore = new WeakMap<QueryClient, Property>();

/**
 * What the server knows of why the Formulas of a Database stopped working, among all there
 * are: that `then` has another type now.
 */
export function seedTypeBefore(
  client: QueryClient,
  databaseId: string,
  all: readonly NamedDatabase[],
  then: Property | null,
) {
  let before: TypeBefore | null = null;
  if (then) {
    const home = all.find(({ properties }) => properties.some(({ id }) => id === then.id))!;
    const { id, name, type } = home.properties.find((each) => each.id === then.id)!;
    before = { databaseId: home.id, property: { id, name, type }, was: then.type };
    kindsBefore.set(client, then);
  }
  const formulas = formulasAmong(all);
  const { properties } = all.find(({ id }) => id === databaseId)!;
  const everyOne = all.flatMap((each) => each.properties);
  for (const { id, type } of properties) {
    const { problem } = type === "formula" ? formulas.of(id) : {};
    if (!problem) continue;
    const { queryKey } = typeBeforeQuery(databaseId, id, problem, everyOne);
    client.setQueryDefaults(queryKey, { staleTime: Infinity });
    client.setQueryData(queryKey, before);
  }
}

/** Gives each row its number for a new ID, the last one made at the end. */
export const countRows = (client: QueryClient, databaseId: string, propertyId: string) =>
  setIn(client, databaseId, (known) => ({
    ...known,
    rows: known.rows.map((row, index, { length }) => ({
      ...row,
      values: { ...row.values, [propertyId]: length - index },
    })),
  }));

/** Puts a Property into the Trash, as the list of it says it. */
export function intoTheTrash(
  client: QueryClient,
  databaseId: string,
  { id, name, type }: Property,
) {
  const { rows } = client.getQueryData(databaseQuery(databaseId).queryKey)!;
  const entry: TrashEntry = {
    kind: "property",
    id,
    at: Date.now(),
    by: { kind: "person" },
    property: { name, type },
    databaseId,
    values: rows.filter(({ values }) => id in values).length,
    pages: [],
  };
  client.setQueryData<TrashEntry[]>(trashQuery.queryKey, (trash = []) => [entry, ...trash]);
}

export function changeType(client: QueryClient, input: unknown) {
  const { databaseId, propertyId, type, emptying } = input as {
    databaseId: string;
    propertyId: string;
    type: PropertyType;
    emptying: number;
  };
  const { setup, rows } = client.getQueryData(databaseQuery(databaseId).queryKey)!;
  const property = setup.properties.find(({ id }) => id === propertyId)!;
  const held = rows.flatMap(({ values }) =>
    values[propertyId] === undefined ? [] : [values[propertyId]],
  );
  const to = anotherType(property, type, held, () => crypto.randomUUID());
  const { values, misfits, examples } = fitOf(property, to, held, storyDay);
  if (misfits > emptying) {
    const asks: PropertyFit = { values, misfits, examples };
    return { changes: [], asks, kept: null };
  }
  const { id: _id, position, name } = property;
  const old = {
    ...property,
    id: crypto.randomUUID(),
    name: `${name} (${typeName(property.type)})`,
    position: position + 0.5,
  };
  setIn(client, databaseId, (known) => ({
    setup: {
      ...known.setup,
      properties: known.setup.properties.flatMap((each): Property | Property[] =>
        each.id === propertyId
          ? [
              { id: propertyId, position, name, deleted: false, ...to },
              ...(misfits > 0 ? [{ ...old, deleted: true }] : []),
            ]
          : each,
      ),
      views: known.setup.views.map((view) => ({
        ...view,
        shown: view.shown.flatMap((id) => (id === propertyId ? [id, old.id] : id)),
      })),
    },
    rows: known.rows.map(({ page, values: { [propertyId]: was, ...others } }) => {
      const value = settled(to, converted(property, to, was ?? null, storyDay) ?? null);
      return {
        page,
        values: {
          ...others,
          ...(value === null ? {} : { [propertyId]: value }),
          ...(misfits > 0 && was !== undefined ? { [old.id]: was } : {}),
        },
      };
    }),
  }));
  if (misfits > 0) intoTheTrash(client, databaseId, old);
  return { changes: [20], asks: null, kept: misfits > 0 ? old.id : null };
}

/** The type it had, set up as it was then. */
export function giveTypeBack(client: QueryClient, input: unknown) {
  const { databaseId, propertyId } = input as { databaseId: string; propertyId: string };
  const given = changeType(client, input);
  const then = kindsBefore.get(client);
  if (given.asks || then?.id !== propertyId) return given;
  setIn(client, databaseId, (known) => ({
    ...known,
    setup: {
      ...known.setup,
      properties: known.setup.properties.map((each) =>
        each.id === propertyId ? { ...each, ...kindAgain(kindOf(then), kindOf(each)) } : each,
      ),
    },
  }));
  return given;
}

/** A Button of a row, which shows before it is answered too. */
export function press(client: QueryClient, input: unknown) {
  const { page, propertyId } = input as { page: string; propertyId: string };
  const pages = client.getQueryData(pagesQuery.queryKey)!;
  const homeOf = (id: string) => pages.find((each) => each.id === id)?.parentId;
  const { setup, rows } = client.getQueryData(databaseQuery(homeOf(page)!).queryKey)!;
  const button = setup.properties.find(({ id }) => id === propertyId)!;
  const values = rows.find((row) => row.page === page)?.values ?? {};
  const pressed = pressOf(setup, button, { values, today: storyDay, homeOf });
  return pressed.is === "ready"
    ? { changes: [23], values: pressed.values }
    : { changes: [], values: {} };
}

/** The other side of a link, called after the Database that links. */
export function addOtherSide(
  client: QueryClient,
  { databaseId, mirrors }: { databaseId: string; mirrors: string },
) {
  const listed = client.getQueryData(databasesQuery.queryKey)!;
  const home = listed.find(({ properties }) => properties.some(({ id }) => id === mirrors))!;
  const page = client.getQueryData(pagesQuery.queryKey)!.find(({ id }) => id === home.id)!;
  const { properties } = client.getQueryData(databaseQuery(databaseId).queryKey)!.setup;
  const property: Property = {
    id: crypto.randomUUID(),
    position: properties.length + 10,
    name: pageTitle(page),
    type: "pages",
    mirrors,
    linksTo: home.id,
    deleted: false,
  };
  setIn(client, databaseId, ({ rows, setup }) => ({
    rows,
    setup: {
      ...setup,
      properties: [...setup.properties, property],
      views: setup.views.map((view, index) =>
        index === 0 ? { ...view, shown: [...view.shown, property.id] } : view,
      ),
    },
  }));
  return { changes: [24], property };
}

/** Which one is gone shows before it is answered, but in the list of Databases. */
export function removeProperty(client: QueryClient, input: unknown) {
  const { databaseId, propertyId } = input as { databaseId: string; propertyId: string };
  const { setup } = client.getQueryData(databaseQuery(databaseId).queryKey)!;
  intoTheTrash(
    client,
    databaseId,
    setup.properties.find(({ id }) => id === propertyId)!,
  );
  setIn(client, databaseId, (known) =>
    withProperty(known, propertyId, (each) => ({ ...each, deleted: true })),
  );
  return { changes: [21] };
}

export function restoreProperty(
  client: QueryClient,
  { id, databaseId, property }: Extract<TrashEntry, { kind: "property" }>,
) {
  setIn(client, databaseId, ({ setup, rows }) => ({
    rows,
    setup: {
      ...setup,
      properties: setup.properties.map((each) =>
        each.id === id ? { ...each, deleted: false } : each,
      ),
    },
  }));
  return { id, name: property.name, databaseId, changes: [22] };
}

// -- the way back

/** What the window knew before each act, by the changes that made. */
const before = new WeakMap<QueryClient, Map<number, () => void>>();
let last = 100;

/** Remembers what is there now, and puts it there again. */
function asItIs(client: QueryClient): () => void {
  const kept: [QueryKey, unknown][] = [
    ...client.getQueriesData({ queryKey: ["database"] }),
    [pagesQuery.queryKey, client.getQueryData(pagesQuery.queryKey)],
    [trashQuery.queryKey, client.getQueryData(trashQuery.queryKey)],
  ];
  const sayAsNow = SamplePageServers.in(client).textsNow();
  return () => {
    for (const [key, data] of kept) client.setQueryData(key, data);
    sayAsNow();
  };
}

/** Answers a call, and keeps the way back from the changes it says it made. */
export async function answered(client: QueryClient, answer: () => unknown): Promise<unknown> {
  const back = asItIs(client);
  const given = await answer();
  const { changes = [] } = (given ?? {}) as { changes?: number[] };
  const ways = before.get(client) ?? new Map<number, () => void>();
  before.set(client, ways);
  for (const change of changes) ways.set(change, back);
  return given;
}

export function takeBack(client: QueryClient, input: unknown) {
  const { changes } = input as { changes: number[] };
  before.get(client)?.get(changes[0]!)?.();
  return { changes: [(last += 1)], left: [], trashed: [] };
}
