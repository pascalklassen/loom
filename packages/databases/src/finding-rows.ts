// Which rows of a Database have the words that are typed over them, in their title or in
// the values that show.

import {
  fold,
  searchWords,
  type Day,
  type Page,
  type Property,
  type RowValues,
} from "@loom/contract";
import { shownType, valueInWords } from "./values.ts";

/** A row's title and values as one folded text, a line for each. */
export function textOfRow(
  { title }: Pick<Page, "title">,
  values: RowValues,
  properties: readonly Property[],
  as: { today: Day; titleOf: (pageId: string) => string },
): string {
  const lines = properties.flatMap((property) => {
    const value = values[property.id];
    if (value === undefined) return [];
    // A tick says nothing by itself.
    if (shownType(property) === "checkbox") return value === true ? property.name : [];
    const words = valueInWords(property, value, as);
    // An address is found as it is shown, and as it is when it is copied.
    return shownType(property) === "web" ? [words, String(value)] : words;
  });
  return fold([title, ...lines].join("\n"));
}

/** Answers whether a row's text has each of the words that were typed, wherever they stand in it, as Search does. */
export function hasTyped(typed: string): (text: string) => boolean {
  const words = searchWords(typed);
  return (text) => words.every((word) => text.includes(word));
}
