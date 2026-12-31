// Which of a View's settings its layout goes by. The others stay in the View, for the day it
// has a layout that does again.

import type { RowOpening, View, ViewLayout } from "@loom/contract";

/** Its rows stand one under the other, in Groups that fold and with totals under them. */
export const isInLines = (layout: ViewLayout): boolean => layout === "table" || layout === "list";

/** It shows no row, only what they come to. Without totals of its own it counts them. */
export const addsUp = (layout: ViewLayout): boolean => layout === "figures" || layout === "chart";

export const hasGroups = (layout: ViewLayout): boolean => isInLines(layout) || layout === "chart";
/** Its rows stand on days. */
export const hasDays = (layout: ViewLayout): boolean =>
  layout === "calendar" || layout === "timeline";

export const hasTotals = (layout: ViewLayout): boolean => isInLines(layout) || addsUp(layout);

/** It has rows of its own to open. A dashboard's are in its tiles, each a View by itself. */
export const opensRows = (layout: ViewLayout): boolean => !addsUp(layout) && layout !== "dashboard";

/**
 * How the rows of a layout open until the person says otherwise: over a calendar and a gallery,
 * which need all their room, and beside what is gone through line by line. A Custom block
 * may be a tool of its own, so its rows open as pages.
 */
export function usualOpening(layout: ViewLayout): RowOpening {
  if (layout === "custom") return "page";
  return layout === "calendar" || layout === "gallery" ? "center" : "side";
}

export const openingOf = ({ layout, opens }: Pick<View, "layout" | "opens">): RowOpening =>
  opens ?? usualOpening(layout);

/** What to set for that: nothing of its own where it is the usual one, so that it goes along with the layout. */
export const openingSet = (
  { layout }: Pick<View, "layout">,
  to: RowOpening,
): Pick<View, "opens"> => ({ opens: to === usualOpening(layout) ? null : to });
