// A Database's Views as an agent reads them: by the names of the Properties, and in
// the words it gives them back with.

import { titleColumn, type DatabaseSetup, type View, type ViewLayout } from "@loom/contract";
import {
  columnName,
  columnsFrom,
  conditionInWords,
  daysFrom,
  foldedOf,
  shownIn,
  skippedBecause,
  sortWays,
  titleNameOf,
  viewsOf,
} from "@loom/databases";

/** A line for each, the one that opens first on top. */
export function viewsForAgent(setup: DatabaseSetup): string {
  return [
    "Views, the first one opens first:",
    ...viewsOf(setup).map((view) => lineOf(setup, view)),
  ].join("\n- ");
}

/** "a board with columns from State, folded: Done, No State" */
function boardInWords(setup: DatabaseSetup, view: View): string {
  const from = columnsFrom(setup, view);
  const { by } = from;
  if (!by) {
    return from.lost
      ? `a board without columns [skipped: ${from.lost.name} was deleted, or is of another type now]`
      : "a board without columns [it takes them from no Property]";
  }
  const folded = foldedOf(by, view).map((column) => columnName(by, column));
  return `a board with columns from ${by.name}${folded.length > 0 ? `, folded: ${folded.join(", ")}` : ""}`;
}

/** "a calendar with its rows on the days of Due" */
function calendarInWords(setup: DatabaseSetup, view: View): string {
  const from = daysFrom(setup, view);
  if (from.on) return `a calendar with its rows on the days of ${from.on.name}`;
  return from.lost
    ? `a calendar without days [skipped: ${from.lost.name} was deleted, or gives no day now]`
    : "a calendar without days [it takes them from no Property]";
}

const layoutInWords: Record<ViewLayout, (setup: DatabaseSetup, view: View) => string> = {
  table: () => "a table",
  board: boardInWords,
  calendar: calendarInWords,
};

function lineOf(setup: DatabaseSetup, view: View): string {
  const { name, layout, match, filters, sorts, widths } = view;
  const propertyOf = (id: string) => setup.properties.find((each) => each.id === id);
  const skipped = (asked: Parameters<typeof skippedBecause>[1]) =>
    skippedBecause(setup, asked)
      ? " [skipped: that Property or value was deleted, or is of another type now]"
      : "";
  const about = [
    layoutInWords[layout](setup, view),
    ...(filters.length > 0
      ? [
          `rows where ${match} of these ${match === "all" ? "are" : "is"} true: ${filters
            .map((each) => `${conditionInWords(setup, each)}${skipped(each)}`)
            .join(", ")}`,
        ]
      : ["all rows"]),
    sorts.length > 0
      ? `sorted by ${sorts
          .map((sort) => {
            const property = propertyOf(sort.property);
            const way = property ? sortWays(property)[sort.down ? 1 : 0] : "";
            return `${property?.name ?? ""} (${way})${skipped(sort)}`;
          })
          .join(", then ")}`
      : "in the order by hand",
    `shows ${
      shownIn(setup, view)
        .map((property) => property.name)
        .join(", ") || "only the title"
    }`,
    ...(Object.keys(widths).length > 0
      ? [
          `widths ${Object.entries(widths)
            .flatMap(([id, width]) => {
              const column = id === titleColumn ? titleNameOf(setup) : propertyOf(id)?.name;
              return column ? `${column} ${width}` : [];
            })
            .join(", ")}`,
        ]
      : []),
  ];
  return `${name}: ${about.join("; ")}`;
}
