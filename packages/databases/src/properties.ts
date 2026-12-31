// A Database's Properties: which there are, and what they may be called.

import {
  maxNamesKept,
  maxPropertyName,
  plainTitleName,
  titleColumn,
  type DatabaseSetup,
  type Property,
  type PropertyKind,
  type PropertyType,
  type View,
} from "@loom/contract";
import { oneCalled, sameName, typeName } from "@loom/formula";
import { inEachLanguage, t } from "@loom/language";
import { takenBy } from "./names.ts";
import { startOf } from "./options.ts";
import { newView } from "./views.ts";

/** What a Property is called that keeps the values of one that became another type: "Length (Text)". */
export const nameOfOld = ({ name, type }: Pick<Property, "name" | "type">): string =>
  oldName(name, typeName(type));

function oldName(name: string, type: string): string {
  const typed = ` (${type})`;
  return `${name.slice(0, maxPropertyName - typed.length)}${typed}`;
}

/** Whether `kept` is that name of `was`, whichever language it was made in. */
export const isNameOfOld = (kept: string, was: Pick<Property, "name" | "type">): boolean =>
  inEachLanguage(`databases.types.${was.type}`).some((type) => oldName(was.name, type) === kept);

/** The names a Property had, once it is called `now`: the last one first, each once. */
export function namesKept(
  { name, was = [] }: Pick<Property, "name" | "was">,
  now: string,
): string[] | undefined {
  const names = [...new Set([name, ...was])].filter((each) => !sameName(each, now));
  return names.length > 0 ? names.slice(0, maxNamesKept) : undefined;
}

type Named = Pick<Property, "id" | "name" | "deleted">;

/** Those of a Database that aren't in the Trash, in order. */
export function propertiesOf({ properties }: Pick<DatabaseSetup, "properties">): Property[] {
  return properties.filter(({ deleted }) => !deleted).toSorted((a, b) => a.position - b.position);
}

/** Whether it is the other side of a link: it shows which rows link here, and holds nothing itself. */
export const isMirror = ({ mirrors }: Pick<Property, "mirrors">): boolean => mirrors !== undefined;

/** Whether what a row shows for it is worked out each time, and not kept in the row. */
export const isReckoned = (property: Pick<Property, "type" | "mirrors">): boolean =>
  property.type === "formula" || isMirror(property);

/** The other sides of a Property that are there, each with the Database it is in. */
export const otherSidesOf = <Database extends Pick<DatabaseSetup, "properties">>(
  databases: readonly Database[],
  propertyId: string,
): { property: Property; database: Database }[] =>
  databases.flatMap((database) =>
    propertiesOf(database)
      .filter(({ mirrors }) => mirrors === propertyId)
      .map((property) => ({ property, database })),
  );

/** Those a new View shows, by their ids: all that aren't hidden. */
export const shownAtFirst = (setup: Pick<DatabaseSetup, "properties">): string[] =>
  propertiesOf(setup)
    .filter(({ hidden }) => !hidden)
    .map(({ id }) => id);

/** What a Property is set up with, apart from its name and place, and from whether it is hidden. */
export function kindOf({
  id: _id,
  position: _position,
  name: _name,
  deleted: _deleted,
  hidden: _hidden,
  was: _was,
  ...kind
}: Property): PropertyKind {
  return kind;
}

/** Those a View shows, in its order. */
export function shownIn(
  { properties }: Pick<DatabaseSetup, "properties">,
  { shown }: Pick<View, "shown">,
): Property[] {
  const there = new Map(propertiesOf({ properties }).map((property) => [property.id, property]));
  return shown.flatMap((id) => there.get(id) ?? []);
}

/** What the names in a Database are taken by: its Properties, and the column of the titles. */
interface AllNamed extends Pick<DatabaseSetup, "titleName"> {
  properties: readonly Named[];
}

/** What the column of the rows' titles is called. */
export const titleNameOf = ({ titleName }: Pick<DatabaseSetup, "titleName">): string =>
  titleName ?? t("databases.title");

/** Whether a name means the rows' titles. "Title" always does, but where a Property has that name. */
export const isTitleNamed = (name: string, { properties, titleName }: AllNamed): boolean =>
  sameName(name, titleNameOf({ titleName })) ||
  (sameName(name, plainTitleName) &&
    !oneCalled(
      properties.filter((each) => !each.deleted),
      name,
    ));

/** The name that is there already, as it is written there. */
const nameThere = (
  name: string,
  { properties, titleName }: AllNamed,
  own?: string,
): string | undefined => {
  const title = { id: titleColumn, name: titleNameOf({ titleName }) };
  return takenBy(name, [title, ...properties.filter((each) => !each.deleted)], own)?.name;
};

/**
 * Why a Property can't have this name, in a sentence to show beside it; null when
 * it can. `own` is the one that is renamed, or `titleColumn`. An empty name is no trouble here: one
 * that is made is then called after its type, one that is renamed keeps its name.
 */
export function nameTrouble(name: string, setup: AllNamed, own?: string): string | null {
  if (/[[\]"]/.test(name)) return t("databases.trouble.nameSigns");
  if (name.trim().length > maxPropertyName) {
    return t("databases.trouble.nameTooLong", { most: maxPropertyName });
  }
  const there = nameThere(name, setup, own);
  return there === undefined ? null : t("databases.trouble.propertyThere", { name: there });
}

/** The name, or with a number behind it the first that isn't taken: "Text 2". */
export function freeName(name: string, setup: AllNamed): string {
  let free = name;
  for (let count = 2; nameThere(free, setup) !== undefined; count += 1) free = `${name} ${count}`;
  return free;
}

/**
 * Why a Database can't get a Property of this type, beside its name; null when it
 * can. A second Status would leave open which one says that a Task is done.
 */
export function typeTrouble(type: PropertyType, properties: readonly Property[]): string | null {
  const status =
    type === "status"
      ? properties.find(({ type: each, deleted }) => each === "status" && !deleted)
      : undefined;
  return status ? t("databases.trouble.isStatusAlready", { property: status.name }) : null;
}

/** A Property that is to be made; without `options` it has those its type starts with. */
export type NewProperty = Pick<Property, "name" | "hidden" | "mirrors"> & PropertyKind;

export const newProperty = (
  property: NewProperty,
  position: number,
  newId: () => string,
): Property => ({
  id: newId(),
  position,
  ...startOf(property.type, newId),
  ...property,
  deleted: false,
});

/** The rows' titles as one more Property to ask for or to go by: a text, by the id `titleColumn`. */
export const askedTitle = (setup: Pick<DatabaseSetup, "titleName">): Property =>
  newProperty({ name: titleNameOf(setup), type: "text" }, -1, () => titleColumn);

/**
 * A new Database's setup: these Properties, and one table that shows them all.
 * `dueDate` is the name of the Date that is marked as the due date, and `titleName` what the
 * column of the rows' titles is called.
 */
export function newSetup(
  properties: readonly NewProperty[],
  newId: () => string,
  { dueDate, titleName }: { dueDate?: string | undefined; titleName?: string | undefined } = {},
): DatabaseSetup {
  const made = properties.map((property, position) => newProperty(property, position, newId));
  const shown = shownAtFirst({ properties: made });
  const due = dueDate !== undefined && oneCalled(made, dueDate);
  return {
    properties: made,
    views: [newView({ name: t("databases.starts.table"), shown }, 0, newId())],
    ...(due ? { dueDate: due.id } : {}),
    ...(titleName !== undefined && titleName !== plainTitleName ? { titleName } : {}),
  };
}
