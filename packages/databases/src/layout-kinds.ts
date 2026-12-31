// Which of a View's settings its layout goes by. The others stay in the View, for the day it
// has a layout that does again.

import type { ViewLayout } from "@loom/contract";

/** Its rows stand one under the other, in Groups that fold and with totals under them. */
export const isInLines = (layout: ViewLayout): boolean => layout === "table" || layout === "list";

/** It shows no row, only what they come to. Without totals of its own it counts them. */
export const addsUp = (layout: ViewLayout): boolean => layout === "figures" || layout === "chart";

export const hasGroups = (layout: ViewLayout): boolean => isInLines(layout) || layout === "chart";
/** Its rows stand on days. */
export const hasDays = (layout: ViewLayout): boolean =>
  layout === "calendar" || layout === "timeline";

export const hasTotals = (layout: ViewLayout): boolean => isInLines(layout) || addsUp(layout);
