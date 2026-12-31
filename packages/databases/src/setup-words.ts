// What was done to a Database's setup, in words: for the chat, and for its history, which
// also says how it was set up. A new setting has its words here, once, for both.

import {
  statusParts,
  type DatabaseSetup,
  type Property,
  type SetupEdit,
  type StatusPart,
  type ViewChart,
  type ViewCondition,
  type ViewLayout,
  type ViewSettings,
} from "@loom/contract";
import { typeName, type Formulas } from "@loom/formula";
import { t } from "@loom/language";
import { columnName, columnsFrom, foldedOf } from "./boards.ts";
import { setInWords, setsInWords } from "./buttons.ts";
import { daysFrom } from "./calendars.ts";
import { tilesOf } from "./dashboards.ts";
import { colourName, coloursOf } from "./colours.ts";
import { filterInWords } from "./filters.ts";
import { lineOf } from "./formulas.ts";
import { groupsFrom } from "./groups.ts";
import { addsUp, hasDays, hasGroups, hasTotals } from "./layout-kinds.ts";
import { idInWords } from "./numbers.ts";
import { hasOptions, optionsOf, partName } from "./options.ts";
import { isMirror, isNameOfOld, propertiesOf, shownIn, titleNameOf } from "./properties.ts";
import { remindersInWords } from "./reminder-words.ts";
import { repeatInWords, repeatNames } from "./repeats.ts";
import { setupChanges } from "./setup-changes.ts";
import { rulesInWords } from "./rules.ts";
import { fillInWords } from "./fill.ts";
import { todayWhenInWords } from "./today-when.ts";
import { underOf } from "./sub-items.ts";
import { totalKindName, totalsIn, type CountingTotal } from "./totals.ts";
import { lookName, valueInWords } from "./values.ts";
import {
  conditionInWords,
  filtersOf,
  sortsOf,
  sortWays,
  titleAndProperties,
  viewsOf,
} from "./views.ts";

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
        if (edit.to === null) return t("databases.did.startsEmpty");
        return t("databases.did.startsFrom", { template: titleOf(edit.to) });
      }
      if (edit.field === "dueDate") {
        return t(edit.to === null ? "databases.did.noDueDate" : "databases.did.dueDate", {
          property,
        });
      }
      if (edit.field === "titleName") {
        const [from, to] = [edit.before, edit.to].map((name) => name ?? titleNameOf({}));
        return t("databases.did.renamed", { from: from!, to: to! });
      }
      if (edit.field === "quickEntry") return t("databases.did.quickEntry");
      if (edit.field === "waits") {
        const { to, before } = edit;
        if (!to) return t("databases.did.waitNoMore", { property });
        if (before?.by !== to.by) return t("databases.did.waitBy", { property });
        return t(to.moves ? "databases.did.waitMoves" : "databases.did.waitStays");
      }
      return t(edit.to ? "databases.did.made" : "databases.did.madePlain");
    case "template":
      return edit.to === null
        ? t("databases.did.repeatsNoMore", { template })
        : t("databases.did.repeats", {
            template,
            repeat: repeatInWords(edit.to, undefined, { by: property || undefined }),
          });
    case "view":
      switch (edit.field) {
        case "there":
          return edit.to
            ? t("databases.did.viewAdded", { view: edit.to.name })
            : t("databases.did.viewDeleted", { view: edit.before?.name ?? view });
        case "name":
          return t("databases.did.viewRenamed", { from: String(edit.before), to: String(edit.to) });
        case "position":
          return t("databases.did.viewsMoved");
        case "match":
        case "filters":
          return t("databases.did.filter", { view });
        case "sorts":
          return t("databases.did.sorting", { view });
        case "shown":
          return t("databases.did.shown", { view });
        case "widths":
          return t("databases.did.widths", { view });
        case "wrapped":
          return t("databases.did.wrapped", { view });
        case "layout":
          return t(`databases.did.layouts.${edit.to as ViewLayout}`, { view });
        case "by":
          return edit.to === null
            ? t("databases.did.columnsFromNothing", { view })
            : t("databases.did.columnsFrom", { view, property });
        case "folded":
          return t("databases.did.folded", { view });
        case "on":
          return edit.to === null
            ? t("databases.did.daysFromNothing", { view })
            : t("databases.did.daysFrom", { view, property });
        case "groups":
          return edit.to
            ? t("databases.did.grouped", { view, property })
            : t("databases.did.ungrouped", { view });
        case "under":
          return edit.to === null
            ? t("databases.did.sideBySide", { view })
            : t("databases.did.subItems", { view, property });
        case "chart":
          return drawnNow(view, edit.to as ViewChart);
        case "gallery":
          return t("databases.did.gallery", { view });
        case "calendar":
          return t("databases.did.calendar", { view });
        case "timeline":
          return t("databases.did.timeline", { view });
        case "tiles":
          return t("databases.did.tiles", { view });
        case "block":
          return edit.to === null
            ? t("databases.did.drawnByNothing", { view })
            : t("databases.did.drawnBy", { view, block: titleOf(edit.to as string) });
        case "totals":
          return t("databases.did.totals", { view });
        case "colours":
          return t("databases.did.colors", { view });
        case "opens":
          return t("databases.did.opens", { view });
      }
    // oxlint-disable-next-line no-fallthrough -- each field above returns
    case "property":
      switch (edit.field) {
        case "there":
          if (edit.to?.deleted) return t("databases.did.keptOld", { property: edit.to.name });
          return edit.to
            ? t("databases.did.added", { property: edit.to.name })
            : t("databases.did.deleted", { property: edit.before?.name ?? property });
        case "name":
          return t("databases.did.renamed", { from: String(edit.before), to: String(edit.to) });
        case "type":
          return t("databases.did.typed", { property, type: typeName(edit.to.type) });
        case "deleted":
          return t(edit.to ? "databases.did.deleted" : "databases.did.restored", { property });
        case "look":
        case "decimals":
        case "bar":
        case "prefix":
          return t("databases.did.looks", { property });
        case "formula":
          return t("databases.did.formula", { property });
        case "sets":
          return t("databases.did.sets", { property });
        case "remind":
          return edit.to.length > 0
            ? t("databases.did.reminds", { property, when: remindersInWords(edit.to) })
            : t("databases.did.remindsNoMore", { property });
        case "todayWhen":
          return t(edit.to === null ? "databases.did.noToday" : "databases.did.today", {
            property,
          });
        case "rules":
          return t("databases.did.rules", { property });
        case "fill":
          return t(edit.to === null ? "databases.did.noFill" : "databases.did.fill", { property });
        case "hidden":
          return t(edit.to ? "databases.did.hidden" : "databases.did.shownAgain", { property });
        case "linksTo":
          return edit.to === null
            ? t("databases.did.linksToAny", { property })
            : t("databases.did.linksTo", { property, database: titleOf(edit.to) });
        case "sprints":
          return t(edit.to === null ? "databases.did.noSprints" : "databases.did.sprints", {
            property,
          });
        case "single":
          return t(edit.to ? "databases.did.linksToOne" : "databases.did.linksToSeveral", {
            property,
          });
      }
    // oxlint-disable-next-line no-fallthrough -- each field above returns
    case "option":
      switch (edit.field) {
        case "there":
          return edit.to
            ? t("databases.did.optionAdded", { option: edit.to.name, property })
            : t("databases.did.optionDeleted", { option: edit.before?.name ?? option, property });
        case "name":
          return t("databases.did.optionRenamed", {
            from: String(edit.before),
            to: String(edit.to),
            property,
          });
        case "part":
          return t("databases.did.optionPart", {
            option,
            part: partName(edit.to as StatusPart),
            property,
          });
        case "position":
          return t("databases.did.optionsMoved", { property });
        case "colour":
          return t("databases.did.optionColors", { property });
      }
  }
}

// -- between two setups

/**
 * What changed from one setup to another, a line for each thing. Undefined is a Page that
 * was no Database. Widths, what goes on in a next line and what is folded are seldom what someone looks for: unless it
 * is to be the `whole` of it, they are said only where nothing else changed.
 */
export function setupChangesInWords(
  from: DatabaseSetup | undefined,
  to: DatabaseSetup | undefined,
  titleOf: (pageId: string) => string,
  { whole = false }: { whole?: boolean } = {},
): string[] {
  if (!to) return from ? [t("databases.did.madePlain")] : [];
  if (!from) {
    const added = setupChangesInWords({ properties: [], views: to.views }, to, titleOf);
    return [t("databases.did.made"), ...added];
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
  const others = lines.filter(([{ field }]) => !isSeldomMeant.has(field));
  return [...new Set((others.length > 0 && !whole ? others : lines).map(([, words]) => words))];
}

const isSeldomMeant: ReadonlySet<string> = new Set(["widths", "wrapped", "folded"]);

const named = <Each extends { id: string }>(id: string, ...lists: (readonly Each[])[]) =>
  lists.flat().find((each) => each.id === id);

/** What the things are called that a change is about, by their names after it. */
function namesIn(edit: SetupEdit, from: DatabaseSetup, to: DatabaseSetup) {
  if (edit.of === "view") {
    const { field, to: next } = edit;
    const id =
      field === "by" || field === "on" || field === "under"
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
    if (edit.field === "waits") {
      const by = (edit.to ?? edit.before)?.by ?? "";
      return { property: named(by, to.properties, from.properties)?.name };
    }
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
    return !edit.to?.deleted || from.properties.some((was) => isNameOfOld(edit.to!.name, was));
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
  const rules = rulesInWords(property, properties, { titleOf });
  if (rules) {
    const itself = heldInWords({ ...property, rules: [] }, titleOf, formulas, properties);
    return [itself, rules].filter(Boolean).join("; ");
  }
  const filled = fillInWords(property);
  if (filled) {
    const { fill: _fill, ...others } = property;
    const itself = heldInWords(others, titleOf, formulas, properties);
    return [itself, filled].filter(Boolean).join("; ");
  }
  if (hasOptions(type)) {
    const options = optionsOf(property);
    if (options.length === 0) return t("databases.holds.noValues");
    if (type !== "status") return options.map(({ name }) => name).join(", ");
    return statusParts
      .map((part) => {
        const names = options.filter((each) => each.part === part).map(({ name }) => name);
        return `${partName(part)}: ${names.join(", ")}`;
      })
      .join("; ");
  }
  if (type === "pages") {
    if (isMirror(property)) {
      return t("databases.holds.otherSide", { database: titleOf(linksTo ?? "") });
    }
    if (linksTo === undefined) {
      return t(single ? "databases.holds.onePage" : "databases.holds.anyPage");
    }
    return t(single ? "databases.holds.onePageFrom" : "databases.holds.pagesFrom", {
      database: titleOf(linksTo),
    });
  }
  if (type === "button") {
    const sets = (property.sets ?? []).flatMap(({ property: id, to }) => {
      const of = named(id, properties);
      return of ? setInWords(of, to, { titleOf }) : [];
    });
    return sets.length > 0
      ? t("databases.holds.sets", { sets: setsInWords(sets) })
      : t("databases.holds.setsNothing");
  }
  // As the first one looks.
  if (type === "id") return idInWords(1, property);
  if (type === "date") {
    const when = todayWhenInWords(property, properties);
    const today = when && t("databases.holds.today", { when });
    if (!property.remind?.length) return today;
    const reminds = remindersInWords(property.remind);
    return today
      ? t("databases.holds.todayReminds", { today, when: reminds })
      : t("databases.holds.reminds", { when: reminds });
  }
  const digits =
    decimals === 0
      ? t("databases.holds.noDecimals")
      : t("databases.holds.decimals", { count: decimals ?? 0 });
  return [
    type === "formula" && lineOf(formulas, property.id),
    look && lookName(look),
    decimals !== undefined && digits,
    bar !== undefined && t("databases.holds.bar", { top: valueInWords(property, bar) }),
  ]
    .filter(Boolean)
    .join(", ");
}

export const layoutName = (layout: ViewLayout): string => t(`databases.layouts.${layout}`);
/** "“Hours” draws bars", or "“Hours” draws a line, each added to those before it" */
const drawnNow = (view: string, { kind, running }: ViewChart): string =>
  running && kind !== "parts"
    ? t(`databases.did.drawsRunning.${kind}`, { view })
    : t(`databases.did.draws.${kind}`, { view });

/** What a View is, and shows of which rows, in which order. What is skipped says nothing. */
export function viewInWords(
  setup: DatabaseSetup,
  view: ViewSettings,
): { layout: string; rows: string; order: string; shown: string; colours: string } {
  const folded = foldedIn(setup, view);
  const asked = askedIn(setup, view);
  const sorted = sortsOf(setup, view).map(({ property: id, down }) => {
    const property = named(id, titleAndProperties(setup))!;
    const way = sortWays(property)[down ? 1 : 0];
    // "A to Z" keeps its capital.
    return { property: property.name, way: /^[A-Z] /.test(way) ? way : way.toLowerCase() };
  });
  const shown = shownIn(setup, view).map(({ name }) => name);
  const totals = totalsShown(setup, view).map(totalInFull);
  return {
    layout:
      folded.length > 0
        ? t("databases.holds.folded", {
            view: kindOfView(setup, view),
            columns: folded.join(", "),
          })
        : kindOfView(setup, view),
    rows: asked === null ? t("databases.holds.everyRow") : t("databases.holds.where", { asked }),
    order:
      sorted.length === 0
        ? t("databases.holds.byHand")
        : sorted
            .map((by, index) =>
              t(index === 0 ? "databases.holds.sorted" : "databases.holds.sortedWithin", by),
            )
            .join(t("databases.holds.next")),
    shown: [
      shown.join(", ") || t("databases.holds.onlyTitle"),
      ...(totals.length > 0 ? [t("databases.holds.totals", { totals: totals.join(", ") })] : []),
    ].join("; "),
    colours: coloursOf(setup, view)
      .map((each) =>
        t("databases.holds.color", {
          color: colourName(each.colour),
          asked: conditionInWords(setup, each),
        }),
      )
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
    ({ property }) => named(property, titleAndProperties(setup))!.name,
  );
  return [
    kindOfView(setup, view),
    ...(asked === null ? [] : [t("databases.holds.rowsWhere", { asked })]),
    ...(sorted.length > 0
      ? [t("databases.holds.sortedBy", { properties: sorted.join(t("databases.holds.next")) })]
      : []),
  ].join(", ");
}

const columnsBy = (setup: DatabaseSetup, view: ViewSettings) =>
  view.layout === "board" ? columnsFrom(setup, view).by : null;

/** "Table", "Dashboard of Open and Hours", "Table grouped by State", "Board by State", "Calendar by Due" */
function kindOfView(setup: DatabaseSetup, view: ViewSettings): string {
  const by = hasDays(view.layout) ? daysFrom(setup, view).on : columnsBy(setup, view);
  if (by)
    return t("databases.holds.layoutBy", { layout: layoutName(view.layout), property: by.name });
  if (view.layout === "dashboard") {
    const names = tilesOf(setup, view).map((each) => each.view.name);
    const layout = layoutName(view.layout);
    return names.length > 0
      ? t("databases.holds.dashboardOf", { layout, views: names.join(", ") })
      : layout;
  }
  const groups = groupsInWords(setup, view);
  if (view.layout === "chart") {
    const { kind, running } = view.chart;
    const chart = t(`databases.chartsWithin.${kind}`);
    const drawn = groups
      ? t("databases.holds.chartBy", { chart, groups })
      : t("databases.holds.chart", { chart });
    return running && kind !== "parts" ? t("databases.holds.addedUp", { chart: drawn }) : drawn;
  }
  const layout = layoutName(view.layout);
  const grouped = groups ? t("databases.holds.groupedBy", { layout, groups }) : layout;
  const under = underOf(setup, view);
  return under
    ? t("databases.holds.withSubItems", { layout: grouped, property: under.name })
    : grouped;
}

/** What a table or a list is grouped by and a chart goes by: "State", "the month of Due"; null for a View without groups. */
export function groupsInWords(setup: DatabaseSetup, view: ViewSettings): string | null {
  if (!hasGroups(view.layout)) return null;
  const from = groupsFrom(setup, view);
  if (!from.by) return null;
  return from.step
    ? t("databases.holds.stepOf", {
        step: t(`databases.stepsWithin.${from.step}`),
        property: from.by.name,
      })
    : from.by.name;
}

/** The totals a View shows: a board, say, shows none, and figures and a chart always one, of the rows if of nothing else. */
export function totalsShown(setup: DatabaseSetup, view: ViewSettings): CountingTotal[] {
  if (!hasTotals(view.layout)) return [];
  const totals = totalsIn(setup, view);
  return addsUp(view.layout) && totals.length === 0 ? [{ property: null, total: "count" }] : totals;
}

/** "Sum of Hours", "Count", "Sum of Cost, called “Spent”" */
export const totalInFull = ({ property, total, label }: CountingTotal): string => {
  const kind = totalKindName(total);
  const what = property ? t("databases.totalOf", { total: kind, property: property.name }) : kind;
  return label === undefined ? what : t("databases.totalCalled", { total: what, label });
};

/** The names of a board's folded columns, as they stand. A group may be of any day, so a table's aren't said. */
function foldedIn(setup: DatabaseSetup, view: ViewSettings): string[] {
  const by = columnsBy(setup, view);
  return by ? foldedOf(by, view).map((column) => columnName(by, column)) : [];
}

/** "Size is Small and (Due is today or Due is empty)", null where it asks nothing. */
function askedIn(setup: DatabaseSetup, view: ViewSettings): string | null {
  const filters = filtersOf(setup, view);
  return filters.length === 0
    ? null
    : filterInWords<ViewCondition>({ match: view.match, filters }, (each) =>
        conditionInWords(setup, each),
      );
}
