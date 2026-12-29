// A Database's Properties and Views: which there are, and what they may be called.

import {
  maxPropertyName,
  type DatabaseSetup,
  type Property,
  type PropertyType,
  type View,
} from "@loom/contract";

/** What each type is called, and a Property of it that got no name. */
export const typeNames: Record<PropertyType, string> = {
  text: "Text",
  number: "Number",
  checkbox: "Checkbox",
  date: "Date",
};

type Named = Pick<Property, "id" | "name" | "deleted">;

/** Those of a Database that aren't in the Trash, in order. */
export function propertiesOf({ properties }: Pick<DatabaseSetup, "properties">): Property[] {
  return properties.filter(({ deleted }) => !deleted).toSorted((a, b) => a.position - b.position);
}

/** Those a View shows, in its order. */
export function shownIn(
  { properties }: Pick<DatabaseSetup, "properties">,
  { shown }: Pick<View, "shown">,
): Property[] {
  const there = new Map(propertiesOf({ properties }).map((property) => [property.id, property]));
  return shown.flatMap((id) => there.get(id) ?? []);
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** The name that is there already, as it is written there. The title has its column too. */
const takenBy = (name: string, properties: readonly Named[], own?: string): string | undefined =>
  [{ name: "Title" }, ...properties.filter((each) => !each.deleted && each.id !== own)].find(
    (each) => same(each.name, name),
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

/** A Property that is to be made. */
export type NewProperty = Pick<Property, "name" | "type">;

/** A new Database's setup: these Properties, and one table that shows them all. */
export function newSetup(properties: readonly NewProperty[], newId: () => string): DatabaseSetup {
  const made = properties.map(({ name, type }, position): Property => ({
    id: newId(),
    position,
    name,
    type,
    deleted: false,
  }));
  const shown = made.map(({ id }) => id);
  return {
    properties: made,
    views: [{ id: newId(), position: 0, name: "Table", layout: "table", shown }],
  };
}
