// What a row holds, as text in an export: in words for a Page's file and a table in
// one, bare for a spreadsheet. This is the one place where a Property's value becomes
// text here. A Formula (#104) is one more value, worked out on the day of the export:
// give it to both functions as the row's other values come.

import type { Property, RowValues } from "@loom/contract";
import { valueInWords } from "@loom/databases";
import { words, type Leading } from "@loom/pages/written-out";

/** As a person reads it, on whichever day: nothing when it is empty. */
export function valueToRead(property: Property, values: RowValues): Leading[] {
  const text = valueInWords(property, values[property.id] ?? null);
  return text === "" ? [] : [words(text)];
}

/** For a cell a spreadsheet can count with: a number is one, a day is written as 2026-12-28. */
export function valueToCount(property: Property, values: RowValues): string | number {
  const value = values[property.id] ?? null;
  if (typeof value === "number") return value;
  return property.type === "date" && typeof value === "string"
    ? value
    : valueInWords(property, value);
}
