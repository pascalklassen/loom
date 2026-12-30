// What is typed for a quick note that becomes a row, beside its title. It is kept by the
// Properties' ids, so that it stands in its field again after the box, or Loom, was
// closed, and reads the same on a phone that hears of a changed Database days later.

import type { Day, Property, QuickValue } from "@loom/contract";
import { quickStart, readQuickValue } from "@loom/databases";
import { t } from "@loom/language";

/** By the Properties' ids; those the person hasn't touched aren't there. */
export type TypedValues = Readonly<Record<string, QuickValue>>;

/** What stands in a Property's field. */
export const standsIn = (typed: TypedValues, property: Property, today: Day): QuickValue =>
  typed[property.id] ?? {
    property: property.id,
    name: property.name,
    words: quickStart(property, today),
  };

/** What a row gets, of all that its Database asks for: one that was emptied says so. */
export const valuesOf = (typed: TypedValues, asks: readonly Property[], today: Day): QuickValue[] =>
  asks
    .map((property) => ({ ...standsIn(typed, property, today), name: property.name }))
    .filter(({ property, words }) => words.trim() !== "" || typed[property]);

/** Why it can't be read, in a sentence to show beside it. */
export function troubleIn(property: Property, value: QuickValue, today: Day): string | null {
  const read = readQuickValue(property, value, today);
  return "trouble" in read ? read.trouble : null;
}

/** "Height “tall”" */
export const misfitInWords = ({ name, words }: Pick<QuickValue, "name" | "words">): string =>
  t("quickNote.misfit", { property: name, words });

/** The same in the row's text, a line each: "Height: tall". */
export const withLines = (text: string, values: readonly QuickValue[]): string =>
  [
    text.trimEnd(),
    ...values
      .filter(({ words }) => words.trim() !== "")
      .map(({ name, words }) => `${name}: ${words.trim()}`),
  ].join("\n");
