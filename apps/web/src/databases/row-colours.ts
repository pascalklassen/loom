// How a row looks in the colour a rule of its View gives it. The kit's `row-` utilities change
// what the row and all in it is set on, so its fixed ends, a card and what shows over a row's
// end follow by themselves.

import type { RowColour } from "@loom/contract";

/** For what has a surface of its own: a card, a row on a day of a calendar. */
export const colouredCard: Record<RowColour, string> = {
  red: "row-red",
  amber: "row-amber",
  green: "row-green",
  faint: "row-faint",
};

/** For a row of a table, which lies on the page. */
export const colouredRow: Record<RowColour, string> = {
  red: "row-red bg-background",
  amber: "row-amber bg-background",
  green: "row-green bg-background",
  faint: "row-faint",
};

/** For one of a list: its words start at the page's edge, so its fill goes past them. */
export const colouredListRow: Record<RowColour, string> = {
  red: "row-red -mx-2 bg-background px-2",
  amber: "row-amber -mx-2 bg-background px-2",
  green: "row-green -mx-2 bg-background px-2",
  faint: "row-faint",
};

/** For a figure, whose place is a fill of its own. */
export const colouredFigure: Record<RowColour, string> = colouredRow;
