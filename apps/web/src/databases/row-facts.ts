// What a row says of its values beside its title, where no column's name stands over
// them: in a list and on a board's cards.

import type { Property, StoredValue } from "@loom/contract";
import { barOf, shownType, valueInWords } from "@loom/databases";
import { usePageNames } from "../pages/linked.ts";
import type { ShownRows } from "./view-frame.tsx";

/** On one line with its name. */
const named = ({ name }: Property, words: string) => `${name}\u00a0${words}`;

/** Answers with a row's values in words, those that say anything, in the View's order. */
export function useRowFacts({
  properties,
  valuesOf,
  waits,
  today,
  bars = false,
}: Pick<ShownRows, "properties" | "valuesOf" | "waits" | "today"> & {
  /** Numbers with a bar stand on lines of their own beside it (`RowBars`). */
  bars?: boolean;
}): (rowId: string) => string[] {
  const titleOf = usePageNames();
  /** Nothing else says what a bare number is, nor what is ticked. */
  const fact = (property: Property, value: StoredValue) => {
    const type = shownType(property);
    if (type === "checkbox") return value === true ? property.name : "";
    const words = valueInWords(property, value, { today, titleOf });
    return type === "number" ? named(property, words) : words;
  };
  return (rowId) => {
    const values = valuesOf(rowId);
    return properties.flatMap((property) => {
      if (bars && barOf(property, values[property.id]) !== null) return [];
      if (waits(property.id)) return named(property, "…");
      const value = values[property.id];
      return (value !== undefined && fact(property, value)) || [];
    });
  };
}
