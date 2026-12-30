// The colours of a View's rows: a list of rules, each a condition as its filter has them
// and a colour. The first that holds for a row counts.

import type { RowColour, RowValues, View } from "@loom/contract";
import { holdsIn, skippedBecause, type Viewed } from "./views.ts";

export const colourNames: Record<RowColour, string> = {
  red: "Red",
  amber: "Amber",
  green: "Green",
  faint: "Faint",
};

type Coloured = Pick<View, "colours">;

/** The rules that count: none of a deleted Property or value. */
export const coloursOf = (setup: Viewed["setup"], { colours }: Coloured): View["colours"] =>
  colours.filter((each) => skippedBecause(setup, each) === null);

/** What colour a row has, or null. */
export function colourIn({
  setup,
  view,
  waits = () => false,
  ...at
}: Pick<Viewed, "setup" | "today" | "page"> & {
  view: Coloured;
  /** Whether what a Property gives isn't known yet: then neither is which rule is the first. */
  waits?: (propertyId: string) => boolean;
}): (values: RowValues) => RowColour | null {
  const rules = coloursOf(setup, view);
  const known = rules.findIndex(({ property }) => waits(property));
  const holding = (known === -1 ? rules : rules.slice(0, known)).map((rule) => ({
    colour: rule.colour,
    holds: holdsIn(setup, rule, at),
  }));
  return (values) => holding.find(({ holds }) => holds(values))?.colour ?? null;
}
