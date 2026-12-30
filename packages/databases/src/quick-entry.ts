// A row from Quick note: which Properties of a Database are asked for beside the title, and
// how what was typed into one is read. A note may have waited on a phone for days, so a
// value goes by the Property's id, and says in words what was meant.

import type { DatabaseSetup, Day, Property, PropertyType, QuickValue } from "@loom/contract";
import { plainNumber } from "./csv-cells.ts";
import { hasOptions, optionOf } from "./options.ts";
import { propertiesOf, shownIn } from "./properties.ts";
import { readValue, type ReadValue } from "./values.ts";
import { viewsOf } from "./views.ts";

/** Those that take a second to fill in, on a phone too. */
const quickTypes: ReadonlySet<PropertyType> = new Set([
  "text",
  "number",
  "date",
  "checkbox",
  "choice",
  "status",
]);

/** How many it asks for where nobody said which. */
const askedAtFirst = 3;

/** Whether Quick note can ask for it. */
export const isQuick = ({ type }: Pick<Property, "type">): boolean => quickTypes.has(type);

/** Those it can ask for at all, in the Database's order. */
export const quickProperties = (setup: Pick<DatabaseSetup, "properties">): Property[] =>
  propertiesOf(setup).filter(isQuick);

/**
 * What it asks for, in order: the ones the person picked, or else the first few that the
 * first View shows. One that is deleted by now, or of another type, is passed over.
 */
export function quickEntryOf(
  setup: Pick<DatabaseSetup, "properties" | "views" | "quickEntry">,
): Property[] {
  if (setup.quickEntry) return shownIn(setup, { shown: setup.quickEntry }).filter(isQuick);
  const [first] = viewsOf(setup);
  return first ? shownIn(setup, first).filter(isQuick).slice(0, askedAtFirst) : [];
}

/** What a Property starts with in the box: a Date with today. */
export const quickStart = ({ type }: Pick<Property, "type">, today: Day): string =>
  type === "date" ? today : "";

/**
 * The value that is meant. A number may be typed with a comma or a point, as in the
 * person's own country: "12,50" and "12.50" are the same, and "1,200" is a thousand and more.
 */
export function readQuickValue(
  property: Property,
  { words, option }: Pick<QuickValue, "words" | "option">,
  today: Day,
): ReadValue {
  if (!isQuick(property)) return { trouble: "Quick note can't fill this in any more." };
  // A value that was renamed since is still the one.
  if (option !== undefined && hasOptions(property.type) && optionOf(property, option)) {
    return { value: option };
  }
  if (property.type !== "number") return readValue(property, words, today);
  const text = words.trim();
  const plain = plainNumber(text, "point") ?? plainNumber(text, "comma") ?? text;
  return readValue(property, plain, today);
}
