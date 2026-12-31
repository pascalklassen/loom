// What a row says of its values beside its title, where no column's name stands over
// them: in a list and on a board's cards.

import type { Property, StoredValue } from "@loom/contract";
import { barOf, restInWords, shownType, valueInWords } from "@loom/databases";
import { usePageNames } from "../pages/linked.ts";
import { useSaidFrom } from "./shown-rows.ts";
import type { ShownRows } from "./view-frame.tsx";

/** On one line with its name. */
const named = ({ name }: Property, words: string) => `${name}\u00a0${words}`;

/** Answers with a row's values in words, those that say anything, in the View's order. */
export function useRowFacts({
  properties,
  valuesOf,
  waits,
  today,
}: Pick<ShownRows, "properties" | "valuesOf" | "waits" | "today">): (
  rowId: string,
  /** Which of them are asked for. */
  of?: readonly Property[],
) => string[] {
  const titleOf = usePageNames();
  const from = useSaidFrom(today);
  /** Nothing else says what a bare number is, nor what is ticked. */
  const fact = (property: Property, value: StoredValue) => {
    const type = shownType(property);
    if (type === "checkbox") return value === true ? property.name : "";
    const words = valueInWords(property, value, { today: from, titleOf });
    return type === "number" ? named(property, words) : words;
  };
  return (rowId, of = properties) => {
    const values = valuesOf(rowId);
    return of.flatMap((property) => {
      if (waits(property.id)) return named(property, "…");
      const value = values[property.id];
      return (value !== undefined && fact(property, value)) || [];
    });
  };
}

/**
 * The same where the days stand over the rows, as in a calendar: first what its Date says
 * beside that day, its time or when it ends, unless the View shows all of the Date.
 */
export function useFactsOfADay(
  shown: Parameters<typeof useRowFacts>[0] & { on: Property },
): (rowId: string) => string[] {
  const factsOf = useRowFacts(shown);
  const { on, properties, valuesOf, today } = shown;
  if (properties.some(({ id }) => id === on.id)) return factsOf;
  return (rowId) => {
    const says = restInWords(String(valuesOf(rowId)[on.id] ?? ""), today);
    return says ? [says, ...factsOf(rowId)] : factsOf(rowId);
  };
}

/**
 * The same where a number with a bar stands beside it on a line of its own (`RowBars`): the
 * others in words, and the Properties of the bars. `most` counts both, in the View's order.
 */
export function useFactsAndBars(
  shown: Parameters<typeof useRowFacts>[0],
  most = Infinity,
): (rowId: string) => { facts: string[]; bars: Property[] } {
  const { properties, valuesOf } = shown;
  const factsOf = useRowFacts(shown);
  return (rowId) => {
    const values = valuesOf(rowId);
    const said = properties
      .map((property) => ({
        property,
        isBar: barOf(property, values[property.id]) !== null,
        facts: factsOf(rowId, [property]),
      }))
      .filter(({ facts }) => facts.length > 0)
      .slice(0, most);
    return {
      facts: said.flatMap(({ isBar, facts }) => (isBar ? [] : facts)),
      bars: said.flatMap(({ isBar, property }) => (isBar ? [property] : [])),
    };
  };
}
