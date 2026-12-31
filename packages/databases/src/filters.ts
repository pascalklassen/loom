// A View's filter as it is put together: conditions, and groups of them that count as one.

import type { ConditionGroup, ViewCondition, ViewFilter } from "@loom/contract";
import { t } from "@loom/language";

type Match = ConditionGroup["match"];
/** A group of conditions of whatever kind: as they are kept, or as an agent asks for them. */
interface GroupOf<Asked> {
  match: Match;
  filters: readonly Asked[];
}

export const isGroup = <Asked extends object>(
  filter: Asked | GroupOf<Asked>,
): filter is GroupOf<Asked> => "filters" in filter;

/** Every condition of a filter in order, those in its groups too. */
export const conditionsIn = (filters: readonly ViewFilter[]): ViewCondition[] =>
  filters.flatMap((each) => ("filters" in each ? each.filters : each));

/** The filter with only the conditions that are to stay, and without a group that has none left. */
export const filtersWhere = (
  filters: readonly ViewFilter[],
  stays: (condition: ViewCondition) => boolean,
): ViewFilter[] =>
  filters.flatMap((each) => {
    if (!("filters" in each)) return stays(each) ? each : [];
    const left = each.filters.filter(stays);
    return left.length > 0 ? { ...each, filters: left } : [];
  });

/**
 * The conditions a row has to fit whatever else it holds, of a filter in which all count.
 * Of several of which any will do, it is none.
 */
export const surelyAsked = (match: Match, filters: readonly ViewFilter[]): ViewCondition[] =>
  match === "any" && filters.length > 1
    ? []
    : filters.flatMap((each) => ("filters" in each ? surelyAsked(each.match, each.filters) : each));

/** "Size is Small and (Due is today or Due is empty)" */
export function filterInWords<Asked extends object>(
  { match, filters }: { match: Match; filters: readonly (Asked | GroupOf<Asked>)[] },
  inWords: (condition: Asked) => string,
): string {
  return filters
    .map((each) => {
      if (!isGroup(each)) return inWords(each);
      const words = filterInWords<Asked>(each, inWords);
      return filters.length > 1 && each.filters.length > 1 ? `(${words})` : words;
    })
    .join(t(match === "all" ? "databases.holds.and" : "databases.holds.or"));
}
