// What a row says of its values beside its title, where no column's name stands over
// them: in a list and on a board's cards.

import type { Day, Property, RowValues, StoredValue } from "@loom/contract";
<<<<<<< HEAD
import { shownType, valueInWords } from "@loom/databases";
=======
import { valueInWords } from "@loom/databases";
>>>>>>> origin/dev
import { usePageNames } from "../pages/linked.ts";

/** Answers with a row's values in words, those that say anything, in the View's order. */
export function useRowFacts(
  properties: readonly Property[],
  valuesOf: (rowId: string) => RowValues,
  today: Day,
): (rowId: string) => string[] {
  const titleOf = usePageNames();
  /** Nothing else says what a bare number is, nor what is ticked. */
  const fact = (property: Property, value: StoredValue) => {
    const type = shownType(property);
    if (type === "checkbox") return value === true ? property.name : "";
    const words = valueInWords(property, value, { today, titleOf });
    // On one line with its name.
    return type === "number" ? `${property.name}\u00a0${words}` : words;
  };
  return (rowId) => {
    const values = valuesOf(rowId);
    return properties.flatMap((property) => {
      const value = values[property.id];
      return (value !== undefined && fact(property, value)) || [];
    });
  };
}
