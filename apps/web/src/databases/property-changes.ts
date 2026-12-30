// What the person changes about a Database's Properties: they come and go, get another
// name, type, limit or look, and so do the values of a Choice, Tags or a Status. Each shows at once
// where this window can tell what it does, and is kept at once.

import {
  counted,
  plainTitleName,
  rowsIn,
  type ButtonSet,
  type DatabaseSetup,
  type DatabaseSnapshot,
  type NumberLook,
  type Option,
  type Property,
  type PropertyFit,
  type PropertyType,
  type Reminder,
  type StatusPart,
  type TodayWhen,
  type View,
} from "@loom/contract";
import {
  hasOptions,
  insteadOf,
  optionOf,
  placed,
  positionAtEnd,
  settled,
  titleNameOf,
  typeName,
  viewsThatLost,
} from "@loom/databases";
import type { Formula } from "@loom/formula";
import { MutationObserver, type QueryClient } from "@tanstack/react-query";
import { sayFailed } from "../failure.ts";
import { pagesQuery } from "../pages/pages-query.ts";
import { orpc } from "../rpc/client.ts";
import {
  aheadOf,
  atOnce,
  change,
  databaseNow,
  did,
  withDelta,
  withProperty,
  withRow,
} from "./database-query.ts";
import { rememberChanges } from "./ways-back.ts";

/** Adds a Property, which shows in `view`, if there is one. Null when that failed, which it says. */
export async function addProperty(
  queryClient: QueryClient,
  databaseId: string,
  {
    name,
    type,
    formula,
    lost = "",
    view,
  }: {
    name: string;
    type: PropertyType;
    /** A Formula's line, by ids. */
    formula?: string | undefined;
    /** What the person loses when it fails. */
    lost?: string;
    view: View | undefined;
  },
): Promise<{ property: Property; changes: number[] } | null> {
  const adding = new MutationObserver(
    queryClient,
    orpc.database.addProperty.mutationOptions(atOnce),
  );
  let property: Property;
  let changes: number[];
  const call = adding.mutate({
    databaseId,
    type,
    ...(name.trim() ? { name: name.trim() } : {}),
    ...(formula === undefined ? {} : { formula }),
    ...(view ? { view: view.id } : {}),
  });
  rememberChanges(queryClient, databaseId, call);
  try {
    ({ property, changes } = await call);
  } catch (error) {
    sayFailed("add the Property", error, { before: lost });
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
        ...known.setup,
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
  if (type === "status" && rows.length > 0) did(queryClient, tasksNow(rows.length), changes);
  return { property, changes };
}

/** Has the column of the rows' titles go by another name. */
export async function renameTitle(
  queryClient: QueryClient,
  databaseId: string,
  setup: DatabaseSetup,
  called: string,
): Promise<void> {
  // The usual name is kept as none, so that it follows the language.
  const name = called === titleNameOf({}) ? plainTitleName : called;
  const renaming = new MutationObserver(
    queryClient,
    orpc.database.renameTitle.mutationOptions(atOnce),
  );
  await aheadOf(
    queryClient,
    {
      databaseId,
      apply: (known) => {
        const { titleName: _was, ...others } = known.setup;
        return {
          ...known,
          setup: name === plainTitleName ? others : { ...others, titleName: name },
        };
      },
    },
    () => renaming.mutate({ databaseId, name }),
    `rename ${titleNameOf(setup)}`,
  );
}

const tasksNow = (rows: number) =>
  rows === 1 ? "Its row is a Task now." : `Its ${rows} rows are Tasks now.`;
const noTasks = (rows: number) =>
  rows === 1 ? "Its row is no longer a Task." : `Its ${rows} rows are no longer Tasks.`;

/**
 * Another name, what a Pages Property may link to, how a number looks, a Formula's line by
 * ids, all that a Button sets, all the reminders of a Date, or when that gets today. Null when that failed, which it says.
 */
export async function changeProperty(
  queryClient: QueryClient,
  databaseId: string,
  property: Property,
  to: {
    name?: string;
    linksTo?: string | null;
    single?: boolean;
    look?: NumberLook | null;
    decimals?: number | null;
    bar?: number | null;
    formula?: string;
    sets?: ButtonSet[];
    remind?: Reminder[];
    todayWhen?: TodayWhen;
    hidden?: boolean;
  },
  /** What the person loses when it fails. */
  lost = "",
): Promise<{ changes: number[] } | null> {
  const changing = new MutationObserver(
    queryClient,
    orpc.database.changeProperty.mutationOptions(atOnce),
  );
  // What is null isn't set any more.
  const settings = Object.fromEntries(
    Object.entries(to).map(([field, value]) => [field, value ?? undefined]),
  );
  return await aheadOf(
    queryClient,
    {
      databaseId,
      apply: (known) => withProperty(known, property.id, (each) => ({ ...each, ...settings })),
    },
    () => changing.mutate({ databaseId, propertyId: property.id, ...to }),
    to.name !== undefined
      ? `rename ${property.name}`
      : to.formula !== undefined
        ? `change the Formula of ${property.name}`
        : to.sets !== undefined
          ? `change what ${property.name} sets`
          : to.remind !== undefined
            ? `change when ${property.name} reminds`
            : to.todayWhen !== undefined
              ? `change when ${property.name} is set to today`
              : to.hidden !== undefined
                ? `${to.hidden ? "hide" : "show"} ${property.name}`
                : property.type === "pages"
                  ? `change what ${property.name} links to`
                  : `change how ${property.name} looks`,
    lost,
  );
}

/** What to say when a line that works can't be kept. */
export const lostLine = ({ line }: Pick<Formula, "line">) => `“${line}” wasn't kept.`;

/** Another line for a Formula; a line says so and offers Undo. */
export async function changeFormula(
  queryClient: QueryClient,
  databaseId: string,
  property: Property,
  formula: Formula,
): Promise<void> {
  const to = { formula: formula.stored };
  const lost = lostLine(formula);
  const answer = await changeProperty(queryClient, databaseId, property, to, lost);
  if (!answer || answer.changes.length === 0) return;
  did(queryClient, `Changed the Formula of ${property.name}.`, answer.changes);
}

/**
 * Gives a Property another type; a line says so and offers Undo. Where more values than
 * `emptying` don't fit it changes nothing and answers how many: that is asked first.
 */
export async function changeType(
  queryClient: QueryClient,
  databaseId: string,
  property: Pick<Property, "id" | "name" | "type">,
  {
    type,
    emptying = 0,
    again = false,
    at = databaseId,
  }: {
    type: PropertyType;
    emptying?: number;
    /** It had that type before, and gets it back with what its rows held. */
    again?: boolean;
    /** The Database the person is at, whose Ctrl+Z takes it back. */
    at?: string | undefined;
  },
): Promise<PropertyFit | null> {
  const { id, name, type: was } = property;
  const changing = new MutationObserver(
    queryClient,
    (again ? orpc.database.giveTypeBack : orpc.database.changeType).mutationOptions(atOnce),
  );
  const call = changing.mutate({ databaseId, propertyId: id, type, emptying });
  rememberChanges(queryClient, at, call);
  try {
    const { asks, kept, changes } = await call;
    if (asks || changes.length === 0) return asks;
    const rows = rowsIn(queryClient.getQueryData(pagesQuery.queryKey) ?? [], { id: databaseId });
    const about = [
      ...(type === "status" && rows.length > 0 ? [tasksNow(rows.length)] : []),
      ...(was === "status" ? [noTasks(rows.length)] : []),
      ...(kept ? ["The old one is in the Trash."] : []),
    ].join(" ");
    did(queryClient, `Changed ${name} to ${typeName(type)}.`, changes, {
      description: about || undefined,
      inTrash: kept,
    });
  } catch (error) {
    sayFailed(`change ${name} to ${typeName(type)}`, error);
  }
  return null;
}

/** Puts a Property into the Trash with its values; a line says so and offers Undo. */
export async function removeProperty(
  queryClient: QueryClient,
  databaseId: string,
  { id, name, type }: Property,
): Promise<void> {
  const removing = new MutationObserver(
    queryClient,
    orpc.database.removeProperty.mutationOptions(atOnce),
  );
  const isGone = (known: DatabaseSnapshot) =>
    withProperty(known, id, (each) => ({ ...each, deleted: true }));
  const before = databaseNow(queryClient, databaseId);
  const lost = before ? lostInWords(before.setup, isGone(before).setup) : [];
  const answer = await aheadOf(
    queryClient,
    { databaseId, apply: isGone },
    () => removing.mutate({ databaseId, propertyId: id }),
    `delete ${name}`,
  );
  if (!answer) return;
  const rows = rowsIn(queryClient.getQueryData(pagesQuery.queryKey) ?? [], { id: databaseId });
  const about = [...(type === "status" && rows.length > 0 ? [noTasks(rows.length)] : []), ...lost];
  did(queryClient, `${name} is in the Trash.`, answer.changes, {
    description: about.join(" ") || undefined,
    inTrash: id,
  });
}

/** Which Views show something else now, since what they went by is gone: the first two in full. */
function lostInWords(before: DatabaseSetup, after: DatabaseSetup): string[] {
  const views = viewsThatLost(before, after);
  const more = views.length - 2;
  return [
    ...views.slice(0, 2).map(({ name, lost }) => `“${name}” ${lost.join(", and ")}.`),
    ...(more > 0
      ? [`${counted(more, "more View")} ${more === 1 ? "goes" : "go"} without it too.`]
      : []),
  ];
}

// -- the values of a Choice, Tags or a Status

/** One of them, and where it is. */
interface Which {
  databaseId: string;
  property: Property;
}

/** Makes a new value, and with `row` gives it to a row as its Choice. Null when that failed, which it says. */
export async function addOption(
  queryClient: QueryClient,
  { databaseId, property }: Which,
  { name, part, row }: { name: string; part?: StatusPart | undefined; row?: string },
): Promise<Option | null> {
  const adding = new MutationObserver(queryClient, orpc.database.addOption.mutationOptions(atOnce));
  let option: Option;
  const call = adding.mutate({
    databaseId,
    propertyId: property.id,
    name,
    ...(part ? { part } : {}),
    ...(row ? { row } : {}),
  });
  rememberChanges(queryClient, databaseId, call);
  try {
    ({ option } = await call);
  } catch (error) {
    sayFailed(`make “${name}”`, error);
    return null;
  }
  change(queryClient, databaseId, (known) => {
    const added = withProperty(known, property.id, (each) =>
      optionOf(each, option.id) ? each : { ...each, options: [...(each.options ?? []), option] },
    );
    return row ? withRow(added, row, { [property.id]: option.id }) : added;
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
