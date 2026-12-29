// What the person changes about a Database's Properties: they come, get another name
// or limit, and so do the values of a Choice, Tags or a Status. Each shows at once
// where this window can tell what it does, and is kept at once.

import {
  rowsIn,
  type DatabaseSnapshot,
  type Option,
  type Property,
  type PropertyType,
  type StatusPart,
  type StoredValue,
  type View,
} from "@loom/contract";
import {
  hasOptions,
  insteadOf,
  listIn,
  optionOf,
  placed,
  positionAtEnd,
  settled,
} from "@loom/databases";
import { toast } from "@loom/ui/components/sonner";
import { MutationObserver, type QueryClient } from "@tanstack/react-query";
import { pagesQuery } from "../pages/pages-query.ts";
import { orpc } from "../rpc/client.ts";
import { whyFailed } from "../rpc/connection.ts";
import {
  aheadOf,
  atOnce,
  change,
  takeBack,
  withDelta,
  withProperty,
  withRow,
} from "./database-query.ts";

/** Says what an act did, with its Undo. */
function did(queryClient: QueryClient, words: string, changes: number[]): void {
  const undo = async () => {
    if ((await takeBack(queryClient, changes)) === false) {
      toast("Not all of it is undone", { description: "Some of it was changed again since." });
    }
  };
  toast(words, { action: { label: "Undo", onClick: () => void undo() } });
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
  let changes: number[];
  try {
    ({ property, changes } = await adding.mutate({
      databaseId,
      type,
      ...(name.trim() ? { name: name.trim() } : {}),
      ...(view ? { view: view.id } : {}),
    }));
  } catch (error) {
    toast.error("Couldn't add the Property", { description: whyFailed(error) });
    return null;
  }
  const rows = rowsIn(queryClient.getQueryData(pagesQuery.queryKey) ?? [], { id: databaseId });
  // The server's own word of it may have come first.
  change(queryClient, databaseId, (known) => {
    if (known.setup.properties.some(({ id }) => id === property.id)) return known;
    const { properties, views } = known.setup;
    const added: DatabaseSnapshot = {
      ...known,
      setup: {
        properties: [...properties, property],
        views: views.map((each) =>
          each.id === view?.id ? { ...each, shown: [...each.shown, property.id] } : each,
        ),
      },
    };
    const first = settled(property, null);
    if (first === null) return added;
    const held = new Map(known.rows.map(({ page, values }) => [page, values]));
    return withDelta(added, {
      rows: rows.map(({ id }) => ({ page: id, values: { ...held.get(id), [property.id]: first } })),
    });
  });
  if (type === "status" && rows.length > 0) {
    const words =
      rows.length === 1 ? "Its row is a Task now." : `Its ${rows.length} rows are Tasks now.`;
    did(queryClient, words, changes);
  }
  return property;
}

/** Another name, or what a Pages Property may link to. */
export async function changeProperty(
  queryClient: QueryClient,
  databaseId: string,
  property: Property,
  to: { name?: string; linksTo?: string | null; single?: boolean },
): Promise<void> {
  const changing = new MutationObserver(
    queryClient,
    orpc.database.changeProperty.mutationOptions(atOnce),
  );
  const { linksTo, ...others } = to;
  await aheadOf(
    queryClient,
    {
      databaseId,
      apply: (known) =>
        withProperty(known, property.id, ({ linksTo: before, ...each }) => {
          const now = linksTo === undefined ? before : (linksTo ?? undefined);
          return { ...each, ...others, ...(now === undefined ? {} : { linksTo: now }) };
        }),
    },
    () => changing.mutate({ databaseId, propertyId: property.id, ...to }),
    to.name === undefined ? `change what ${property.name} links to` : `rename ${property.name}`,
  );
}

// -- the values of a Choice, Tags or a Status

/** One of them, and where it is. */
interface Which {
  databaseId: string;
  property: Property;
}

/** Makes a new value, and has a row pick it with `row`. Null when that failed, which it says. */
export async function addOption(
  queryClient: QueryClient,
  { databaseId, property }: Which,
  { name, part, row }: { name: string; part?: StatusPart | undefined; row?: string },
): Promise<Option | null> {
  const adding = new MutationObserver(queryClient, orpc.database.addOption.mutationOptions(atOnce));
  let option: Option;
  try {
    ({ option } = await adding.mutate({
      databaseId,
      propertyId: property.id,
      name,
      ...(part ? { part } : {}),
      ...(row ? { row } : {}),
    }));
  } catch (error) {
    toast.error(`Couldn't make “${name}”`, { description: whyFailed(error) });
    return null;
  }
  change(queryClient, databaseId, (known) => {
    const added = withProperty(known, property.id, (each) =>
      optionOf(each, option.id) ? each : { ...each, options: [...(each.options ?? []), option] },
    );
    if (!row) return added;
    const held = listIn(known.rows.find(({ page }) => page === row)?.values[property.id]);
    const value: StoredValue =
      property.type === "tags" ? [...new Set([...held, option.id])] : option.id;
    return withRow(added, row, { [property.id]: value });
  });
  return option;
}

/** Another name, another part of a Status, or a place in front of another one, null for last. */
export async function changeOption(
  queryClient: QueryClient,
  { databaseId, property }: Which,
  option: Option,
  to: { name?: string; part?: StatusPart; before?: string | null },
): Promise<void> {
  const changing = new MutationObserver(
    queryClient,
    orpc.database.changeOption.mutationOptions(atOnce),
  );
  await aheadOf(
    queryClient,
    {
      databaseId,
      apply: (known) => withProperty(known, property.id, (each) => withOption(each, option.id, to)),
    },
    () => changing.mutate({ databaseId, propertyId: property.id, optionId: option.id, ...to }),
    to.name === undefined ? `move “${option.name}”` : `rename “${option.name}”`,
  );
}

const eachOption = (next: (option: Option) => Option, of: Property): Property => ({
  ...of,
  options: of.options?.map(next),
});

/** As the server does it (src/databases/databases.ts there), so that nothing jumps once it has. */
function withOption(
  property: Property,
  id: string,
  { name, part, before }: { name?: string; part?: StatusPart; before?: string | null },
): Property {
  const moves = part !== undefined && optionOf(property, id)?.part !== part;
  const changed = eachOption(
    (option) =>
      option.id === id
        ? {
            ...option,
            ...(name === undefined ? {} : { name }),
            ...(moves ? { part, position: positionAtEnd(property) } : {}),
          }
        : option,
    property,
  );
  if (before === undefined) return changed;
  const positions = placed(changed, id, before);
  return eachOption(
    (option) => ({ ...option, position: positions.get(option.id) ?? option.position }),
    changed,
  );
}

/** Deletes a value, also from the rows that have it; a line says so and offers Undo. */
export async function removeOption(
  queryClient: QueryClient,
  { databaseId, property }: Which,
  option: Option,
): Promise<void> {
  const removing = new MutationObserver(
    queryClient,
    orpc.database.removeOption.mutationOptions(atOnce),
  );
  const instead = optionOf(property, insteadOf(property, option.id))?.name;
  const answer = await aheadOf(
    queryClient,
    { databaseId, apply: (known) => withoutOption(known, property.id, option.id) },
    () => removing.mutate({ databaseId, propertyId: property.id, optionId: option.id }),
    `delete “${option.name}”`,
  );
  if (!answer) return;
  const { rows, changes } = answer;
  const words =
    rows === 0
      ? `${option.name} is deleted.`
      : property.type === "status"
        ? `${option.name} is deleted. Its ${rows === 1 ? "Task" : `${rows} Tasks`} moved to ${instead}.`
        : `${option.name} is deleted, also from ${rows === 1 ? "1 row" : `${rows} rows`}.`;
  did(queryClient, words, changes);
}

function withoutOption(known: DatabaseSnapshot, propertyId: string, id: string): DatabaseSnapshot {
  const left = withProperty(known, propertyId, (property) => ({
    ...property,
    options: property.options?.map((each) => (each.id === id ? { ...each, deleted: true } : each)),
  }));
  const property = left.setup.properties.find((each) => each.id === propertyId);
  if (!property || !hasOptions(property.type)) return left;
  const rows = known.rows.flatMap(({ page, values }) => {
    const { [propertyId]: held = null, ...others } = values;
    if (![held].flat().includes(id)) return [];
    const now = settled(property, held);
    return [{ page, values: now === null ? others : { ...others, [propertyId]: now } }];
  });
  return withDelta(left, { rows });
}
