// Which Properties a View names, in all of its settings. A new setting that names one
// has its line here, and whoever drops a Property, copies a Database or takes a change
// back asks these.

import type { ViewCondition, ViewSettings } from "@loom/contract";
import { titleColumn } from "@loom/contract";
import { conditionsIn, filtersWhere } from "./filters.ts";
import { hasDays, hasGroups, hasTotals, isInLines } from "./layout-kinds.ts";

/** The View without what names a Property that isn't `there`. */
export function withoutGone<Of extends ViewSettings>(
  view: Of,
  there: Pick<ReadonlySet<string>, "has">,
): Of {
  const isThere = ({ property }: { property: string }) =>
    property === titleColumn || there.has(property);
  return {
    ...view,
    shown: view.shown.filter((id) => there.has(id)),
    filters: filtersWhere(view.filters, isThere),
    sorts: view.sorts.filter(isThere),
    by: view.by !== null && there.has(view.by) ? view.by : null,
    on: view.on !== null && there.has(view.on) ? view.on : null,
    timeline: {
      ...view.timeline,
      until:
        view.timeline.until !== null && there.has(view.timeline.until) ? view.timeline.until : null,
    },
    groups: view.groups && isThere(view.groups) ? view.groups : null,
    under: view.under !== null && there.has(view.under) ? view.under : null,
    totals: view.totals.filter(isThere),
    wrapped: view.wrapped.filter((property) => isThere({ property })),
    colours: view.colours.filter(isThere),
  };
}

/**
 * What a View needs to show the rows it shows, the way it does: a Property that merely
 * shows in it isn't among them, nor what only counts in another layout.
 */
export function neededBy(view: ViewSettings): Pick<ViewCondition, "property" | "value">[] {
  const { layout, by, on, groups, under, timeline } = view;
  return [
    ...conditionsIn(view.filters),
    ...view.sorts,
    ...view.colours,
    ...(layout === "board" && by !== null ? [{ property: by }] : []),
    ...(hasDays(layout) && on !== null ? [{ property: on }] : []),
    ...(layout === "timeline" && timeline.until !== null ? [{ property: timeline.until }] : []),
    ...(hasGroups(layout) && groups ? [{ property: groups.property }] : []),
    ...(isInLines(layout) && under !== null ? [{ property: under }] : []),
    ...(hasTotals(layout) ? view.totals.filter(({ property }) => property !== titleColumn) : []),
  ];
}
