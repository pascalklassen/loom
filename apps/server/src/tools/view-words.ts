// A Database's Views as an agent reads them: by the names of the Properties, and in
// the words it gives them back with.

import {
  pageAddressOf,
  titleColumn,
  type DatabaseSetup,
  type RowOpening,
  type View,
  type ViewChart,
  type ViewCondition,
  type ViewLayout,
} from "@loom/contract";
import {
  columnName,
  columnsFrom,
  conditionInWords,
  daysFrom,
  foldedOf,
  groupsInWords,
  shownIn,
  skippedBecause,
  skippedGroups,
  sortWays,
  tilesOf,
  titleAndProperties,
  wrappedIn,
  titleNameOf,
  totalInFull,
  totalsShown,
  underOf,
  untilOf,
  viewsOf,
  chartName,
} from "@loom/databases";
import { goesBy } from "./view-settings.ts";

/** A line for each, the one that opens first on top. `under` are the lines that belong to one. */
export function viewsForAgent(
  setup: DatabaseSetup,
  under: (view: View) => readonly string[] = () => [],
): string {
  return [
    "Views, the first one opens first:",
    ...viewsOf(setup).map((view) => [viewForAgent(setup, view), ...under(view)].join("\n  - ")),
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

/** "a table with rows in groups by the month of Due, totals: Sum of Hours" */
function tableInWords(setup: DatabaseSetup, view: View): string {
  const groups = groupsInWords(setup, view);
  const skipped = skippedGroups(setup, view);
  const under = underOf(setup, view);
  const totals = totalsShown(setup, view).map(totalInFull);
  return [
    `a ${view.layout}${groups ? ` with rows in groups by ${groups}` : ""}${skipped ? ` without groups [skipped: ${skipped.name} was deleted, or can't make groups now]` : ""}`,
    ...(under ? [`each row under the one its ${under.name} links to`] : []),
    ...(totals.length > 0 ? [`totals: ${totals.join(", ")}`] : []),
  ].join(", ");
}

/** "a calendar with its rows on the days of Due", "a calendar that shows a week with its hours, its rows …" */
function calendarInWords(setup: DatabaseSetup, view: View): string {
  const from = daysFrom(setup, view);
  if (from.on) {
    const shows = view.calendar.step === "week" ? "that shows a week with its hours, " : "with ";
    return `a calendar ${shows}its rows on the days of ${from.on.name}`;
  }
  return from.lost
    ? `a calendar without days [skipped: ${from.lost.name} was deleted, or gives no day now]`
    : "a calendar without days [it takes them from no Property]";
}

/** "a timeline that shows a month at once, its rows begin on Start and end on Due" */
function timelineInWords(setup: DatabaseSetup, view: View): string {
  const from = daysFrom(setup, view);
  const until = untilOf(setup, view);
  if (!from.on) {
    return from.lost
      ? `a timeline without rows [skipped: ${from.lost.name} was deleted, or gives no day now]`
      : "a timeline without rows [they begin on no Property]";
  }
  return `a timeline that shows a ${view.timeline.step} at once, its rows begin on ${from.on.name}${
    until ? ` and end on ${until.name}` : " and are a day long"
  }`;
}

/** "figures: Sum of Hours, Count" */
const figuresInWords = (setup: DatabaseSetup, view: View): string =>
  `figures: ${totalsShown(setup, view).map(totalInFull).join(", ")}`;

/** "a chart: a line of Sum of Hours for each month of Done, each added to those before it" */
function drawnInWords(setup: DatabaseSetup, view: View): string {
  const groups = groupsInWords(setup, view);
  const skipped = skippedGroups(setup, view);
  return [
    `a chart that draws ${chartInWords(view.chart)}`,
    `totals: ${totalsShown(setup, view).map(totalInFull).join(", ")}`,
    groups
      ? `along it stands ${groups}`
      : `it draws nothing [${skipped ? `skipped: ${skipped.name} was deleted, or can't make groups now` : "it has no `groups`"}]`,
  ].join(", ");
}

/** "a gallery of medium cards, each with the first picture or words of its Page" */
const galleryInWords = (_setup: DatabaseSetup, { gallery }: View): string =>
  `a gallery of ${gallery.size} cards${gallery.preview ? ", each with the first picture or words of its Page" : ""}`;

/** "a dashboard that shows these Views: Open, Hours (the whole width)" */
function dashboardInWords(setup: DatabaseSetup, view: View): string {
  const tiles = tilesOf(setup, view).map(
    ({ tile, view: { name } }) => `${name}${tile.wide ? " (the whole width)" : ""}`,
  );
  return tiles.length > 0
    ? `a dashboard that shows these Views: ${tiles.join(", ")}`
    : "a dashboard without Views [it has no `tiles`]";
}
/** "a Custom block draws its rows: /pages/<id>" */
const customInWords = (_setup: DatabaseSetup, { block }: View): string =>
  block === null
    ? "a custom View that draws nothing [it has no `block`]"
    : `a Custom block draws its rows: ${pageAddressOf(block)}`;

const layoutInWords: Record<ViewLayout, (setup: DatabaseSetup, view: View) => string> = {
  table: tableInWords,
  list: tableInWords,
  board: boardInWords,
  gallery: galleryInWords,
  calendar: calendarInWords,
  timeline: timelineInWords,
  feed: () => "a feed: each row with the beginning of its Page",
  figures: figuresInWords,
  chart: drawnInWords,
  dashboard: dashboardInWords,
  custom: customInWords,
};

const openedInWords: Record<RowOpening, string> = {
  side: "a row opens at the side",
  center: "a row opens in the center",
  page: "a row opens as a page",
};

/** "Open: a table; rows where all of these are true: State is To do; …" */
export function viewForAgent(setup: DatabaseSetup, view: View): string {
  const { name, layout, match, filters, sorts, widths, colours } = view;
  const wrapped = goesBy(layout, "wrapped") ? wrappedIn(setup, view) : [];
  const propertyOf = (id: string) => setup.properties.find((each) => each.id === id);
  const skipped = (asked: Parameters<typeof skippedBecause>[1]) =>
    skippedBecause(setup, asked)
      ? " [skipped: that Property or value was deleted, or is of another type now]"
      : "";
  const condition = (each: ViewCondition) => `${conditionInWords(setup, each)}${skipped(each)}`;
  const about = [
    layoutInWords[layout](setup, view),
    ...(filters.length > 0
      ? [
          `rows where ${match} of these ${match === "all" ? "are" : "is"} true: ${filters
            .map((each) =>
              "filters" in each
                ? `${each.match} of (${each.filters.map(condition).join(", ")})`
                : condition(each),
            )
            .join(", ")}`,
        ]
      : ["all rows"]),
    ...(colours.length > 0
      ? [
          `colours, the first that is true counts: ${colours
            .map((each) => `${each.colour} where ${conditionInWords(setup, each)}${skipped(each)}`)
            .join(", ")}`,
        ]
      : []),
    sorts.length > 0
      ? `sorted by ${sorts
          .map((sort) => {
            const property = titleAndProperties(setup).find(({ id }) => id === sort.property);
            const way = property ? sortWays(property)[sort.down ? 1 : 0] : "";
            return `${property?.name ?? ""} (${way})${skipped(sort)}`;
          })
          .join(", then ")}`
      : "in the order by hand",
    ...(view.opens !== null && goesBy(layout, "opens") ? [openedInWords[view.opens]] : []),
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
    ...(wrapped.length > 0
      ? [`long words over several lines in ${wrapped.map((each) => each.name).join(", ")}`]
      : []),
  ];
  return `${name}: ${about.join("; ")}`;
}

/** "bars", "a line, each added to those before it" */
const chartInWords = ({ kind, running }: ViewChart): string =>
  `${kind === "line" ? "a line" : chartName(kind).toLowerCase()}${
    running && kind !== "parts" ? ", each added to those before it" : ""
  }`;
