// What was done to a Database's setup, in words: for the chat, and for its history, which
// also says how it was set up. A new setting has its words here, once, for both.

import {
  plainTitleName,
  statusParts,
  type DatabaseSetup,
  type Property,
  type SetupEdit,
  type StatusPart,
  type ViewChart,
  type ViewLayout,
  type ViewSettings,
} from "@loom/contract";
import { typeNames, type Formulas } from "@loom/formula";
import { columnName, columnsFrom, foldedOf } from "./boards.ts";
import { setInWords, setsInWords } from "./buttons.ts";
import { daysFrom } from "./calendars.ts";
import { chartNames } from "./charts.ts";
import { colourNames, coloursOf } from "./colours.ts";
import { lineOf } from "./formulas.ts";
import { groupsFrom, stepNames } from "./groups.ts";
import { hasOptions, optionsOf, partNames } from "./options.ts";
import { nameOfOld, propertiesOf, shownIn } from "./properties.ts";
import { remindersInWords } from "./reminders.ts";
import { repeatInWords, repeatNames } from "./repeats.ts";
import { setupChanges } from "./setup-changes.ts";
import { todayWhenInWords } from "./today-when.ts";
import { totalNames, totalsIn, type CountingTotal } from "./totals.ts";
import { lookNames, valueInWords } from "./values.ts";
import { conditionInWords, conditionsOf, sortsOf, sortWays, viewsOf } from "./views.ts";

/** A change to a setup, as far as its words go by it. */
export type SetupTold = SetupEdit extends infer Edit
  ? Edit extends SetupEdit
    ? Pick<Edit, "of" | "field" | "to" | "before">
    : never
  : never;

export interface SetupNames {
  /** What the Property is called that it is about, or whose value it is about; a board's columns, a calendar's days, the due date, and what a repeat is for each of, too. */
  property?: string | undefined;
  /** What the View is called that it is about. */
  view?: string | undefined;
  /** What that value is called. */
  option?: string | undefined;
  /** What the Template is called whose repeat it is about. */
  template?: string | undefined;
  /** What a Page is called, by its id. */
  titleOf: (pageId: string) => string;
}

/** "Renamed Price to Cost" */
export function setupInWords(
  edit: SetupTold,
  { property = "", option = "", view = "", template = "", titleOf }: SetupNames,
): string {
  switch (edit.of) {
    case "database":
      if (edit.field === "everyTemplate") {
        if (edit.to === null) return "Every new row starts empty again";
        return `Every new row starts from the Template “${titleOf(edit.to)}”`;
      }
      if (edit.field === "dueDate") {
        return edit.to === null
          ? `${property} is no longer the due date`
          : `Made ${property} the due date`;
      }
      if (edit.field === "titleName") {
        const [was, is] = [edit.before, edit.to].map((name) => name ?? plainTitleName);
        return `Renamed ${was} to ${is}`;
      }
      if (edit.field === "quickEntry") return "Changed what Quick note asks for";
      return edit.to ? "Made it a Database" : "Made it a plain Page again";
    case "template":
      return edit.to === null
        ? `“${template}” makes no rows by itself anymore`
        : `“${template}” makes a row by itself ${repeatInWords(edit.to, undefined, { by: property || undefined })}`;
    case "view":
      switch (edit.field) {
        case "there":
          return edit.to
            ? `Added the View “${edit.to.name}”`
            : `Deleted the View “${edit.before?.name ?? view}”`;
        case "name":
          return `Renamed the View “${edit.before}” to “${edit.to}”`;
        case "position":
          return "Put the Views in order";
        case "match":
        case "filters":
          return `Changed the filter of “${view}”`;
        case "sorts":
          return `Changed the sorting of “${view}”`;
        case "shown":
          return `Changed which Properties “${view}” shows`;
        case "widths":
          return `Changed how wide the columns of “${view}” are`;
        case "layout":
          return `Made “${view}” ${asLayout(edit.to as ViewLayout)}`;
        case "by":
          return `“${view}” takes its columns from ${edit.to === null ? "nothing" : property}`;
        case "folded":
          return `Changed what is folded in “${view}”`;
        case "on":
          return `“${view}” takes its days from ${edit.to === null ? "nothing" : property}`;
        case "groups":
          return edit.to ? `Grouped “${view}” by ${property}` : `Took the groups out of “${view}”`;
        case "chart":
          return `“${view}” draws ${chartInWords(edit.to as ViewChart)}`;
        case "totals":
          return `Changed the totals of “${view}”`;
        case "colours":
          return `Changed the colors of “${view}”`;
      }
    // oxlint-disable-next-line no-fallthrough -- each field above returns
    case "property":
      switch (edit.field) {
        case "there":
          if (edit.to?.deleted) return `Kept the old values in the Trash, as ${edit.to.name}`;
          return edit.to ? `Added ${edit.to.name}` : `Deleted ${edit.before?.name ?? property}`;
        case "name":
          return `Renamed ${edit.before} to ${edit.to}`;
        case "type":
          return `Changed ${property} to ${typeNames[edit.to.type]}`;
        case "deleted":
          return edit.to ? `Deleted ${property}` : `Restored ${property}`;
        case "look":
        case "decimals":
        case "bar":
          return `Changed how ${property} looks`;
        case "formula":
          return `Changed the Formula of ${property}`;
        case "sets":
          return `Changed what ${property} sets`;
        case "remind":
          return edit.to.length > 0
            ? `${property} reminds ${remindersInWords(edit.to)}`
            : `${property} reminds of nothing anymore`;
        case "todayWhen":
          return edit.to === null
            ? `Loom no longer puts today in ${property}`
            : `Changed when Loom puts today in ${property}`;
        case "hidden":
          return edit.to
            ? `Hid ${property} on the pages of rows`
            : `${property} shows on the pages of rows again`;
        case "linksTo":
          return `${property} links ${edit.to === null ? "to any Page" : `only to ${titleOf(edit.to)}`}`;
        case "single":
          return `${property} ${edit.to ? "links to one Page" : "can link to several Pages"}`;
      }
    // oxlint-disable-next-line no-fallthrough -- each field above returns
    case "option":
      switch (edit.field) {
        case "there":
          return edit.to
            ? `Added ${edit.to.name} to ${property}`
            : `Deleted ${edit.before?.name ?? option} from ${property}`;
        case "name":
          return `Renamed ${edit.before} to ${edit.to} in ${property}`;
        case "part":
          return `Moved ${option} to ${partNames[edit.to as StatusPart]} in ${property}`;
        case "position":
          return `Put the values of ${property} in order`;
      }
  }
}

// -- between two setups

/**
 * What changed from one setup to another, a line for each thing. Undefined is a Page that
 * was no Database. Widths and what is folded are seldom what someone looks for: unless it
 * is to be the `whole` of it, they are said only where nothing else changed.
 */
export function setupChangesInWords(
  from: DatabaseSetup | undefined,
  to: DatabaseSetup | undefined,
  titleOf: (pageId: string) => string,
  { whole = false }: { whole?: boolean } = {},
): string[] {
  if (!to) return from ? ["Made it a plain Page again"] : [];
  if (!from) {
    const added = setupChangesInWords({ properties: [], views: to.views }, to, titleOf);
    return ["Made it a Database", ...added];
  }
  const lines = setupChanges(from, to).flatMap((edit): [SetupEdit, string][] => {
    if (!isWorthALine(edit, from, to)) return [];
    const names = {
      ...namesIn(edit, from, to),
      ...(edit.of === "template" ? { template: titleOf(edit.id) } : {}),
      titleOf,
    };
    return [[edit, setupInWords(edit, names)]];
  });
  const others = lines.filter(([{ field }]) => field !== "widths" && field !== "folded");
  return [...new Set((others.length > 0 && !whole ? others : lines).map(([, words]) => words))];
}

const named = <Each extends { id: string }>(id: string, ...lists: (readonly Each[])[]) =>
  lists.flat().find((each) => each.id === id);

/** What the things are called that a change is about, by their names after it. */
function namesIn(edit: SetupEdit, from: DatabaseSetup, to: DatabaseSetup) {
  if (edit.of === "view") {
    const { field, to: next } = edit;
    const id =
      field === "by" || field === "on"
        ? (next as string | null)
        : field === "groups"
          ? (next as ViewSettings["groups"])?.property
          : null;
    const goesBy = id ? named(id, to.properties, from.properties) : null;
    return { view: named(edit.id, to.views, from.views)?.name, property: goesBy?.name };
  }
  if (edit.of === "template") {
    return { property: edit.to ? repeatNames(edit.to, to).by : undefined };
  }
  if (edit.of === "database") {
    return edit.field === "dueDate"
      ? { property: named((edit.to ?? edit.before)!, to.properties, from.properties)?.name }
      : {};
  }
  const property = named(edit.of === "option" ? edit.in : edit.id, to.properties, from.properties);
  return { property: property?.name, option: named(edit.id, property?.options ?? [])?.name };
}

/** Whether a change says something that doesn't follow from another one. */
function isWorthALine(edit: SetupEdit, from: DatabaseSetup, to: DatabaseSetup): boolean {
  if (edit.of === "property" && edit.field === "there") {
    // One in the Trash from the start keeps what another type of its Property couldn't.
    return !edit.to?.deleted || from.properties.some((was) => nameOfOld(was) === edit.to!.name);
  }
  if (edit.of === "option" && edit.field === "position") {
    const orderIn = ({ properties }: DatabaseSetup, other: DatabaseSetup) => {
      const [one, two] = [properties, other.properties].map((all) => named(edit.in, all)!);
      return optionsOf(one!)
        .filter(({ id, part }) => {
          return optionsOf(two!).some((each) => each.id === id && each.part === part);
        })
        .map(({ id }) => id)
        .join();
    };
    return orderIn(from, to) !== orderIn(to, from);
  }
  if (edit.of !== "view") return true;
  if (edit.field === "position") {
    const orderIn = (setup: DatabaseSetup, other: DatabaseSetup) =>
      viewsOf(setup).filter(({ id }) => named(id, other.views));
    return idsOf(orderIn(from, to)) !== idsOf(orderIn(to, from));
  }
  if (edit.field !== "shown") return true;
  // Whether something shows that is new, or gone, goes without saying.
  const inBoth = (shown: readonly string[]) =>
    shown.filter((id) =>
      [from, to].every((setup) => propertiesOf(setup).some((each) => each.id === id)),
    );
  return inBoth(edit.to as string[]).join() !== inBoth(edit.before as string[]).join();
}
const idsOf = (all: readonly { id: string }[]) => all.map(({ id }) => id).join();

// -- a setup as it is

/**
 * What a Property holds, as far as it was set up: its values, a limit, a look, a Formula's
 * line by the names of `formulas`, what a Button sets of these `properties`, or which of them
 * a Date follows. "" for any other.
 */
export function heldInWords(
  property: Property,
  titleOf: (pageId: string) => string,
  formulas: Formulas,
  properties: readonly Property[],
): string {
  const { type, linksTo, single, look, decimals, bar } = property;
  if (hasOptions(type)) {
    const options = optionsOf(property);
    if (options.length === 0) return "No values yet";
    if (type !== "status") return options.map(({ name }) => name).join(", ");
    return statusParts
      .map((part) => {
        const names = options.filter((each) => each.part === part).map(({ name }) => name);
        return `${partNames[part]}: ${names.join(", ")}`;
      })
      .join("; ");
  }
  if (type === "pages") {
    if (linksTo === undefined) return single ? "Only one Page" : "Any Page";
    return `${single ? "Only one Page" : "Pages"} from ${titleOf(linksTo)}`;
  }
  if (type === "button") {
    const sets = (property.sets ?? []).flatMap(({ property: id, to }) => {
      const of = named(id, properties);
      return of ? setInWords(of, to, { titleOf }) : [];
    });
    return sets.length > 0 ? `Sets ${setsInWords(sets)}` : "Sets nothing yet";
  }
  if (type === "date") {
    const today = todayWhenInWords(property, properties);
    const reminds = property.remind?.length ? `reminds ${remindersInWords(property.remind)}` : "";
    const words = [today && `is set to today ${today}`, reminds].filter(Boolean).join(", ");
    return `${words.slice(0, 1).toUpperCase()}${words.slice(1)}`;
  }
  const digits =
    decimals === 0 ? "no decimals" : decimals === 1 ? "1 decimal" : `${decimals} decimals`;
  return [
    type === "formula" && lineOf(formulas, property.id),
    look && lookNames[look],
    decimals !== undefined && digits,
    bar !== undefined && `a bar up to ${valueInWords(property, bar)}`,
  ]
    .filter(Boolean)
    .join(", ");
}

export const layoutNames: Record<ViewLayout, string> = {
  table: "Table",
  board: "Board",
  calendar: "Calendar",
  figures: "Figures",
  chart: "Chart",
};
/** What a View becomes: "a table", but "figures". */
export const asLayout = (layout: ViewLayout): string =>
  layout === "figures" ? layout : `a ${layout}`;

/** "bars", "a line, each added to those before it" */
export const chartInWords = ({ kind, running }: ViewChart): string =>
  `${kind === "line" ? "a line" : chartNames[kind].toLowerCase()}${
    running && kind !== "parts" ? ", each added to those before it" : ""
  }`;

/** What a View is, and shows of which rows, in which order. What is skipped says nothing. */
export function viewInWords(
  setup: DatabaseSetup,
  view: ViewSettings,
): { layout: string; rows: string; order: string; shown: string; colours: string } {
  const folded = foldedIn(setup, view);
  const asked = askedIn(setup, view);
  const sorted = sortsOf(setup, view).map(({ property: id, down }) => {
    const property = named(id, setup.properties)!;
    const way = sortWays(property)[down ? 1 : 0];
    // "A to Z" keeps its capital.
    return `by ${property.name}, ${/^[A-Z] to/.test(way) ? way : way.toLowerCase()}`;
  });
  const shown = shownIn(setup, view).map(({ name }) => name);
  const totals = totalsShown(setup, view).map(totalInFull);
  return {
    layout: `${kindOfView(setup, view)}${folded.length > 0 ? `, folded: ${folded.join(", ")}` : ""}`,
    rows: asked === null ? "Every row" : `Where ${asked}`,
    order: sorted.length === 0 ? "In the order by hand" : sorted.join(", then ").replace(/^b/, "B"),
    shown: [
      shown.join(", ") || "Only the title",
      ...(totals.length > 0 ? [`totals: ${totals.join(", ")}`] : []),
    ].join("; "),
    colours: coloursOf(setup, view)
      .map((each) => `${colourNames[each.colour]} where ${conditionInWords(setup, each)}`)
      .join(", "),
  };
}

/**
 * The same in one line, where its Filter and Sort can't be opened:
 * "Board by State, rows where Size is Small, sorted by Due".
 */
export function viewInALine(setup: DatabaseSetup, view: ViewSettings): string {
  const asked = askedIn(setup, view);
  const sorted = sortsOf(setup, view).map(
    ({ property }) => named(property, setup.properties)!.name,
  );
  return [
    kindOfView(setup, view),
    ...(asked === null ? [] : [`rows where ${asked}`]),
    ...(sorted.length > 0 ? [`sorted by ${sorted.join(", then ")}`] : []),
  ].join(", ");
}

const columnsBy = (setup: DatabaseSetup, view: ViewSettings) =>
  view.layout === "board" ? columnsFrom(setup, view).by : null;

/** "Table", "Table grouped by State", "Board by State", "Calendar by Due" */
function kindOfView(setup: DatabaseSetup, view: ViewSettings): string {
  const by = view.layout === "calendar" ? daysFrom(setup, view).on : columnsBy(setup, view);
  if (by) return `${layoutNames[view.layout]} by ${by.name}`;
  const groups = groupsInWords(setup, view);
  if (view.layout === "chart") {
    const { kind, running } = view.chart;
    const drawn = `Chart: ${chartNames[kind].toLowerCase()}${groups ? ` by ${groups}` : ""}`;
    return running && kind !== "parts" ? `${drawn}, added up` : drawn;
  }
  return `${layoutNames[view.layout]}${groups ? ` grouped by ${groups}` : ""}`;
}

/** What a table is grouped by and a chart goes by: "State", "the month of Due"; null for a View without groups. */
export function groupsInWords(setup: DatabaseSetup, view: ViewSettings): string | null {
  if (view.layout !== "table" && view.layout !== "chart") return null;
  const from = groupsFrom(setup, view);
  if (!from.by) return null;
  return from.step ? `the ${stepNames[from.step].toLowerCase()} of ${from.by.name}` : from.by.name;
}

/** The totals a View shows: a board shows none, and figures and a chart always one, of the rows if of nothing else. */
export function totalsShown(setup: DatabaseSetup, view: ViewSettings): CountingTotal[] {
  if (view.layout === "board" || view.layout === "calendar") return [];
  const totals = totalsIn(setup, view);
  return view.layout !== "table" && totals.length === 0
    ? [{ property: null, total: "count" }]
    : totals;
}

/** "Sum of Hours", "Count", "Sum of Cost, called “Spent”" */
export const totalInFull = ({ property, total, label }: CountingTotal): string => {
  const what = property ? `${totalNames[total]} of ${property.name}` : totalNames[total];
  return label === undefined ? what : `${what}, called “${label}”`;
};

/** The names of a board's folded columns, as they stand. A group may be of any day, so a table's aren't said. */
function foldedIn(setup: DatabaseSetup, view: ViewSettings): string[] {
  const by = columnsBy(setup, view);
  return by ? foldedOf(by, view).map((column) => columnName(by, column)) : [];
}

/** "Size is Small and Due is empty", null where it asks nothing. */
function askedIn(setup: DatabaseSetup, view: ViewSettings): string | null {
  const asked = conditionsOf(setup, view).map((each) => conditionInWords(setup, each));
  return asked.length === 0 ? null : asked.join(view.match === "all" ? " and " : " or ");
}
