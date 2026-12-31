// What the person changes about a Database's Properties: they come and go, get another
// name, type, limit or look, and so do the values of a Choice, Tags or a Status. Each shows at once
// where this window can tell what it does, and is kept at once.

import {
  plainTitleName,
  rowsIn,
  type ButtonSet,
  type DatabaseSetup,
  type DatabaseSnapshot,
  type Fill,
  type NumberLook,
  type Option,
  type OptionColour,
  type Property,
  type PropertyFit,
  type PropertyType,
  type Reminder,
  type StatusPart,
  type TodayWhen,
  type Rule,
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
import { t } from "@loom/language";
import { MutationObserver, type QueryClient } from "@tanstack/react-query";
import { sayWithReason } from "../failure.ts";
import { asSentence } from "../words.ts";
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
    linksTo,
    single,
    mirrors,
    at = databaseId,
    lost = "",
    view,
  }: {
    name: string;
    type: PropertyType;
    /** A Formula's line, by ids. */
    formula?: string | undefined;
    /** Of Pages: the Database whose rows it links to, and whether to one at most. */
    linksTo?: string;
    single?: boolean;
    /** The link in another Database that it is the other side of. The server shows that in the first View. */
    mirrors?: string;
    /** The Database the person is at, whose Ctrl+Z takes it back. */
    at?: string | undefined;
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
    ...(linksTo === undefined ? {} : { linksTo }),
    ...(single === undefined ? {} : { single }),
    ...(mirrors === undefined ? {} : { mirrors }),
    ...(view ? { view: view.id } : {}),
  });
  rememberChanges(queryClient, at, call);
  try {
    ({ property, changes } = await call);
  } catch (error) {
    sayWithReason(t("databases.failed.addProperty"), error, { before: lost });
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
        views: views.map((each, index) =>
          (mirrors === undefined ? each.id === view?.id : index === 0)
            ? { ...each, shown: [...each.shown, property.id] }
            : each,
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
    t("databases.failed.rename", { name: titleNameOf(setup) }),
  );
}

const tasksNow = (count: number) => t("databases.done.tasksNow", { count });
const noTasks = (count: number) => t("databases.done.noTasks", { count });

/**
 * Another name, what a Pages Property may link to, how a number looks, a Formula's line by
 * ids, all that a Button sets, all the reminders of a Date, or when that gets today. Null when that failed, which it says.
 */
export async function changeProperty(
  queryClient: QueryClient,
  databaseId: string,
  property: Property,
  to: PropertyChange,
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
    failedTo(property, to),
    lost,
  );
}

interface PropertyChange {
  name?: string;
  linksTo?: string | null;
  single?: boolean;
  sprints?: string | null;
  look?: NumberLook | null;
  decimals?: number | null;
  bar?: number | null;
  prefix?: string | null;
  formula?: string;
  sets?: ButtonSet[];
  remind?: Reminder[];
  todayWhen?: TodayWhen;
  rules?: Rule[];
  fill?: Fill | null;
  hidden?: boolean;
}

function failedTo({ name, type }: Property, to: PropertyChange): string {
  if (to.name !== undefined) return t("databases.failed.rename", { name });
  if (to.formula !== undefined) return t("databases.failed.formula", { property: name });
  if (to.sets !== undefined) return t("databases.failed.sets", { property: name });
  if (to.remind !== undefined) return t("databases.failed.reminds", { property: name });
  if (to.todayWhen !== undefined) return t("databases.failed.today", { property: name });
  if (to.rules !== undefined) return t("databases.failed.rules", { property: name });
  if (to.fill !== undefined) return t("databases.failed.fill", { property: name });
  if (to.hidden !== undefined) {
    return t(to.hidden ? "databases.failed.hide" : "databases.failed.show", { name });
  }
  return t(type === "pages" ? "databases.failed.links" : "databases.failed.looks", {
    property: name,
  });
}

/** What to say when a line that works can't be kept. */
export const lostLine = ({ line }: Pick<Formula, "line">) =>
  t("databases.failed.notKept", { value: line });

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
  did(
    queryClient,
    asSentence(t("databases.did.formula", { property: property.name })),
    answer.changes,
  );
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
      ...(kept ? [t("databases.done.oldInTrash")] : []),
    ].join(" ");
    did(
      queryClient,
      asSentence(t("databases.did.typed", { property: name, type: typeName(type) })),
      changes,
      {
        description: about || undefined,
        inTrash: kept,
      },
    );
  } catch (error) {
    sayWithReason(t("databases.failed.type", { name, type: typeName(type) }), error);
  }
  return null;
}

/** Puts a Property into the Trash with its values; a line says so and offers Undo. */
export async function removeProperty(
  queryClient: QueryClient,
  databaseId: string,
  { id, name, type }: Property,
  /** The Database the person is at, whose Ctrl+Z takes it back. */
  at = databaseId,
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
    { databaseId, at, apply: isGone },
    () => removing.mutate({ databaseId, propertyId: id }),
    t("databases.failed.delete", { name }),
  );
  if (!answer) return;
  const rows = rowsIn(queryClient.getQueryData(pagesQuery.queryKey) ?? [], { id: databaseId });
  const about = [...(type === "status" && rows.length > 0 ? [noTasks(rows.length)] : []), ...lost];
  did(queryClient, t("databases.done.inTrash", { name }), answer.changes, {
    description: about.join(" ") || undefined,
    inTrash: id,
  });
}

/** Which Views show something else now, since what they went by is gone: the first two in full. */
function lostInWords(before: DatabaseSetup, after: DatabaseSetup): string[] {
  const views = viewsThatLost(before, after);
  const more = views.length - 2;
  return [
    ...views
      .slice(0, 2)
      .map(({ name, lost }) =>
        t("databases.done.lost", { view: name, what: lost.join(t("databases.done.lostAnd")) }),
      ),
    ...(more > 0 ? [t("databases.done.moreLost", { count: more })] : []),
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
    sayWithReason(t("databases.failed.makeOption", { name }), error);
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

/** Another name, another part of a Status, a colour or null for none, or a place in front of another one, null for last. */
export async function changeOption(
  queryClient: QueryClient,
  { databaseId, property }: Which,
  option: Option,
  to: OptionChange,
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
    t(failedOption(to), {
      name: t("common.quoted", { title: option.name }),
    }),
  );
}

const failedOption = ({ name, colour }: OptionChange) =>
  name !== undefined
    ? "databases.failed.rename"
    : colour === undefined
      ? "databases.failed.move"
      : "databases.failed.color";

interface OptionChange {
  name?: string;
  part?: StatusPart;
  colour?: OptionColour | null;
  before?: string | null;
}

const eachOption = (next: (option: Option) => Option, of: Property): Property => ({
  ...of,
  options: of.options?.map(next),
});

/** As the server does it (src/databases/databases.ts there), so that nothing jumps once it has. */
function withOption(
  property: Property,
  id: string,
  { name, part, colour, before }: OptionChange,
): Property {
  const moves = part !== undefined && optionOf(property, id)?.part !== part;
  const changed = eachOption(
    (option) =>
      option.id === id
        ? {
            ...option,
            ...(name === undefined ? {} : { name }),
            ...(colour === undefined ? {} : { colour: colour ?? undefined }),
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
    t("databases.failed.delete", { name: t("common.quoted", { title: option.name }) }),
  );
  if (!answer) return;
  const { rows, changes } = answer;
  const words =
    rows === 0
      ? t("databases.done.deleted", { name: option.name })
      : property.type === "status"
        ? t("databases.done.tasksMoved", { count: rows, option: option.name, to: instead ?? "" })
        : t("databases.done.deletedFrom", { count: rows, option: option.name });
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
