// The colours of a View's rows: a list of rules, each a condition as its filter has them
// and a colour. The first that holds for a row counts.

import type { RowColour, RowValues, StoredValue, View } from "@loom/contract";
import { t } from "@loom/language";
import { looksLikeValues, type Total } from "./totals.ts";
import { shownType } from "./values.ts";
import { conditionCounts, holdsIn, type Viewed } from "./views.ts";

export const colourName = (colour: RowColour): string => t(`databases.colors.${colour}`);

type Coloured = Pick<View, "colours">;

/** The rules that count. */
export const coloursOf = (setup: Viewed["setup"], { colours }: Coloured): View["colours"] =>
  colours.filter((each) => conditionCounts(setup, each));

/** What colour a row has that holds these values, with its title (`withTitle`), or null. */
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

/**
 * What colour a total has where it stands by itself: that of the first rule about its own
 * Property which holds for it, as if a row held it. How many rows there are is no value, and
 * several different ones are not what any row holds.
 */
export function colourOfTotal(
  came: Total,
  { setup, view, ...at }: Pick<Viewed, "setup" | "today"> & { view: Coloured },
): RowColour | null {
  if ("failure" in came || !came.property || !looksLikeValues(came.total)) return null;
  const { id } = came.property;
  const colours = view.colours.filter(({ property }) => property === id);
  const several = Array.isArray(came.value) ? came.value : null;
  if (several && several.length > 1) return null;
  const isList = shownType(came.property) === "tags";
  const value: StoredValue | null = several && !isList ? several[0]! : came.value;
  return colourIn({ setup, view: { colours }, ...at })(value === null ? {} : { [id]: value });
}
