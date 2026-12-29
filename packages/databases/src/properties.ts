// A Database's Properties: which there are, and what they may be called.

import {
  maxPropertyName,
  type DatabaseSetup,
  type Property,
  type PropertyKind,
  type PropertyType,
  type View,
} from "@loom/contract";
import { sameName } from "./names.ts";
import { startOf } from "./options.ts";
import { newView } from "./views.ts";

/** What each type is called, and a Property of it that got no name. */
export const typeNames: Record<PropertyType, string> = {
  text: "Text",
  number: "Number",
  checkbox: "Checkbox",
  date: "Date",
  web: "Web address",
  choice: "Choice",
  tags: "Tags",
  status: "Status",
  pages: "Pages",
  formula: "Formula",
};

/** What a Property is called that keeps the values of one that became another type: "Length (Text)". */
export function nameOfOld({ name, type }: Pick<Property, "name" | "type">): string {
  const typed = ` (${typeNames[type]})`;
  return `${name.slice(0, maxPropertyName - typed.length)}${typed}`;
}

type Named = Pick<Property, "id" | "name" | "deleted">;

/** Those of a Database that aren't in the Trash, in order. */
export function propertiesOf({ properties }: Pick<DatabaseSetup, "properties">): Property[] {
  return properties.filter(({ deleted }) => !deleted).toSorted((a, b) => a.position - b.position);
}

/** The Date that says when a Database's Tasks are due; none is without being marked. */
export const dueDateOf = ({
  properties,
  dueDate,
}: Pick<DatabaseSetup, "properties" | "dueDate">): Property | undefined =>
  properties.find(({ id, type, deleted }) => id === dueDate && type === "date" && !deleted);

/** What a Property is set up with, apart from its name and place. */
export function kindOf({
  id: _id,
  position: _position,
  name: _name,
  deleted: _deleted,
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

/** The name that is there already, as it is written there. The title has its column too. */
const takenBy = (name: string, properties: readonly Named[], own?: string): string | undefined =>
  [{ name: "Title" }, ...properties.filter((each) => !each.deleted && each.id !== own)].find(
    (each) => sameName(each.name, name),
  )?.name;

/**
 * Why a Property can't have this name, in a sentence to show beside it; null when
 * it can. `own` is the one that is renamed. An empty name is no trouble here: one
 * that is made is then called after its type, one that is renamed keeps its name.
 */
export function nameTrouble(
  name: string,
  properties: readonly Named[],
  own?: string,
): string | null {
  if (/[[\]"]/.test(name)) return "A name can't hold [ ] or \".";
  if (name.trim().length > maxPropertyName) {
    return `A name has at most ${maxPropertyName} characters.`;
  }
  const there = takenBy(name, properties, own);
  return there === undefined ? null : `There is already a Property called “${there}”.`;
}

/** The name, or with a number behind it the first that isn't taken: "Text 2". */
export function freeName(name: string, properties: readonly Named[]): string {
  let free = name;
  for (let count = 2; takenBy(free, properties) !== undefined; count += 1)
    free = `${name} ${count}`;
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
  return status ? `${status.name} is one already` : null;
}

/** A Property that is to be made; without `options` it has those its type starts with. */
export type NewProperty = Pick<Property, "name"> & PropertyKind;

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

/** A new Database's setup: these Properties, and one table that shows them all. */
export function newSetup(properties: readonly NewProperty[], newId: () => string): DatabaseSetup {
  const made = properties.map((property, position) => newProperty(property, position, newId));
  const shown = made.map(({ id }) => id);
  return {
    properties: made,
    views: [newView({ name: "Table", shown }, 0, newId())],
  };
}
