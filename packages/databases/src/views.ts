// What a View makes of its Database's rows: which of them fit its filter, in which
// order they come, and what a new one holds from the start. A window runs it over the
// rows it has, so that a change shows at once. What names a Property or a value that
// is gone is skipped, and says so.

import {
  day,
  fold,
  maxViewName,
  statusParts,
  titleColumn,
  type ConditionTest,
  type DatabaseSetup,
  type Day,
  type GroupStep,
  type Page,
  type Property,
  type PropertyType,
  type RowValues,
  type StatusPart,
  type StoredValue,
  type View,
  type ViewColumn,
  type ViewCondition,
  type ViewFilter,
  type ViewSettings,
  type ViewSort,
} from "@loom/contract";
import { oneCalled } from "@loom/formula";
import { t } from "@loom/language";
import { makesColumns } from "./boards.ts";
import { isSettable } from "./buttons.ts";
import { asLine, fits, type Condition } from "./conditions.ts";
import { withoutReminder } from "./dates.ts";
import { addDays, dayInWords } from "./days.ts";
import { conditionsIn, filtersWhere, surelyAsked } from "./filters.ts";
import { takenBy } from "./names.ts";
import { hasOptions, heldValue, optionOf, optionsOf, partName, settled } from "./options.ts";
import { placedAmong } from "./order.ts";
import { askedTitle, propertiesOf } from "./properties.ts";
import type { Gives } from "./formulas.ts";
import { makesGroups, nextStep, stepStart } from "./groups.ts";
import { asksForSprint, linksToSprints, sprintAsked, sprintTests } from "./sprints.ts";
import { makesSubItems } from "./sub-items.ts";
import { totalsOfColumn, withTotal } from "./totals.ts";
import { givesDays, isStamp, shownType, siteOf, valueInWords } from "./values.ts";

type Properties = Pick<DatabaseSetup, "properties" | "titleName">;
type Views = Pick<DatabaseSetup, "views">;
/** What a call gives a row, by Property: null empties it. */
export type GivenValues = Record<string, StoredValue | null>;

// -- conditions

/** What can be asked of each type, the usual one first. */
export const testsFor: Record<PropertyType, readonly ConditionTest[]> = {
  text: ["contains", "lacks", "empty", "filled"],
  number: ["less-than", "more-than", "exactly", "empty", "filled"],
  checkbox: ["ticked", "unticked"],
  date: [
    "today",
    "tomorrow",
    "before-today",
    "next-7-days",
    "last-30-days",
    "this-week",
    "next-week",
    "last-month",
    "this-month",
    "next-month",
    "this-year",
    "on",
    "before",
    "after",
    "empty",
    "filled",
  ],
  web: ["contains", "lacks", "empty", "filled"],
  choice: ["is", "not", "empty", "filled"],
  tags: ["is", "not", "empty", "filled"],
  // A Task always has one.
  status: ["is", "not"],
  pages: ["empty", "filled"],
  // By their names.
  files: ["contains", "lacks", "empty", "filled"],
  // One that works is asked as what it gives (`shownType`).
  formula: [],
  button: [],
  // Every row has one.
  id: ["exactly", "less-than", "more-than"],
  // Asked as the Date they are shown as.
  created: [],
  edited: [],
};

/** The Page a View in a text stands in; one with its Database has none. */
export type ThisPage = Pick<Page, "id" | "parentId">;

/**
 * What can be asked of this one: of links to sprints also whether it is the current one, and
 * in a View that stands in a Page's text (`inPage`) whether it is that Page.
 */
export const testsOf = (property: Property, inPage: boolean): readonly ConditionTest[] => {
  const type = shownType(property);
  if (type !== "pages") return testsFor[type];
  return [
    ...(linksToSprints(property) ? sprintTests : []),
    ...(inPage ? (["this-page"] as const) : []),
    ...testsFor.pages,
  ];
};

/** As they stand after a Property's name. */
export const testInWords = (test: ConditionTest): string => t(`databases.tests.${test}`);

/** Whether it asks for one of the Property's values, or for a part of a Status. */
export const asksForValue = (test: ConditionTest): boolean => test === "is" || test === "not";

/** Whether it asks for a number to compare with. */
export const asksForNumber = (test: ConditionTest): boolean =>
  test === "less-than" || test === "more-than" || test === "exactly";

/** Whether it asks for words to look for. */
export const asksForWords = (test: ConditionTest): boolean =>
  test === "contains" || test === "lacks";

/** Whether it asks for a day of the calendar, not one counted from today. */
export const asksForDay = (test: ConditionTest): boolean =>
  test === "on" || test === "before" || test === "after";

/** Whether it looks for words and has none yet: then it counts for nothing. */
const isBlank = ({ test, value }: Pick<ViewCondition, "test" | "value">): boolean =>
  asksForWords(test) && asLine(String(value ?? "")) === "";

type Asked = ViewCondition["value"];
const isPart = (value: Asked): value is StatusPart => statusParts.some((part) => part === value);

/** "Done" for one of its values, "any under Done" for a whole part, "15%" for a number; null for one it never had. */
export function conditionValueInWords(property: Property, value: Asked): string | null {
  if (typeof value === "number") return valueInWords(property, value, { whole: true });
  if (shownType(property) === "date" && value !== undefined) return dayInWords(value);
  const { options = [] } = property;
  if (isPart(value)) return t("databases.anyUnder", { part: partName(value) });
  return options.find(({ id }) => id === value)?.name ?? null;
}

/** The one of this id, or with `titleColumn` the rows' titles. */
const propertyIn = (setup: Properties, id: string): Property | undefined =>
  id === titleColumn ? askedTitle(setup) : setup.properties.find((each) => each.id === id);

/** What a View can ask about or sort by, the rows' titles first. Of some Properties it can't: `isAskable`, `isSortable`. */
export const titleAndProperties = (setup: Properties): Property[] => [
  askedTitle(setup),
  ...propertiesOf(setup),
];

/**
 * What a row holds, with its title as one more value, by `titleColumn`. It isn't a copy: that
 * would work out all of the row's Formulas.
 */
export const withTitle = (values: RowValues, title: string): RowValues =>
  asLine(title) === ""
    ? values
    : Object.assign(Object.create(values) as RowValues, { [titleColumn]: title });

/** Whether a View can ask anything of a Property: not of a Formula that doesn't work now. */
export const isAskable = (property: Property): boolean => testsFor[shownType(property)].length > 0;

/** What the first condition on a Property asks, until the person says otherwise. */
export function newCondition(property: Property, inPage = false): ViewCondition {
  const [first] = optionsOf(property);
  const test = testsOf(property, inPage).find((each) => first || !asksForValue(each))!;
  return {
    property: property.id,
    test,
    ...(asksForValue(test) && first ? { value: first.id } : {}),
    ...(asksForNumber(test) ? { value: 0 } : {}),
    ...(asksForWords(test) ? { value: "" } : {}),
  };
}

/**
 * What is wrong with a setting of a View. Whoever tells it has words of its own; the rules
 * are here alone.
 */
export type ViewFault =
  /** There is no such Property, it asks for this Page where there is none, or it sorts by one twice. */
  | { is: "gone" | "this-page" | "twice"; property?: undefined }
  /** A Formula that doesn't work now, by which it would filter or sort. */
  | { is: "broken"; in: "filters" | "sorts"; property: Property }
  /** `tests` are what can be asked of it. */
  | { is: "test"; property: Property; tests: readonly ConditionTest[] }
  /**
   * It has no such value, or it sorts by Pages, files or a Button, or its board would have no
   * columns from it, or its calendar no days.
   */
  | { is: "value" | "pages" | "files" | "button" | "columns" | "days"; property: Property }
  /**
   * It compares with no number or day, looks for no words, its rows can't be grouped by it or
   * stand under each other by it, or it has no such total.
   */
  | { is: "number" | "words" | "day" | "groups" | "under" | "total"; property: Property }
  /** Only a Date has days that go together, titles are only counted, and a Property has one total. */
  | { is: "step" | "total-of-titles" | "total-twice"; property?: undefined }
  /** A dashboard would show a View that isn't there, or one of them twice. */
  | { is: "tiles"; property?: undefined };

function conditionFault(
  property: Property | undefined,
  { test, value }: Pick<ViewCondition, "test" | "value">,
  inPage: boolean,
): ViewFault | null {
  if (!inPage && test === "this-page") return { is: "this-page" };
  if (!property) return { is: "gone" };
  const type = shownType(property);
  if (type === "formula") return { is: "broken", in: "filters", property };
  const tests = testsOf(property, inPage);
  if (!tests.includes(test)) return { is: "test", property, tests };
  if (asksForNumber(test)) return typeof value === "number" ? null : { is: "number", property };
  if (asksForWords(test)) return typeof value === "string" ? null : { is: "words", property };
  if (asksForDay(test)) return day.safeParse(value).success ? null : { is: "day", property };
  if (!asksForValue(test)) return null;
  const known = isPart(value)
    ? property.type === "status"
    : property.options?.some(({ id }) => id === value);
  return known ? null : { is: "value", property };
}

function faultInWords(fault: ViewFault): string {
  const property = fault.property?.name ?? "";
  switch (fault.is) {
    case "gone":
      return t("databases.trouble.noProperty");
    case "this-page":
      return t("databases.faults.thisPage");
    case "twice":
      return t("databases.faults.twice");
    case "broken":
      return fault.in === "sorts"
        ? t("databases.faults.brokenSort", { property })
        : t("databases.faults.broken", { property });
    case "test":
      return t("databases.faults.test", { property });
    case "value":
      return t("databases.faults.value", { property });
    case "pages":
      return t("databases.faults.pages", { property });
    case "files":
      return t("databases.faults.files", { property });
    case "button":
      return t("databases.faults.button", { property });
    case "columns":
      return t("databases.faults.columns", { property });
    case "days":
      return t("databases.faults.days", { property });
    case "number":
      return t("databases.faults.number", { property });
    case "words":
      return t("databases.faults.words", { property });
    case "day":
      return t("databases.faults.day", { property });
    case "groups":
      return t("databases.faults.groups", { property });
    case "under":
      return t("databases.faults.under", { property });
    case "step":
      return t("databases.faults.step");
    case "total":
      return t("databases.faults.total", { property });
    case "total-of-titles":
      return t("databases.faults.totalOfTitles");
    case "total-twice":
      return t("databases.faults.totalTwice");
    case "tiles":
      return t("databases.faults.tiles");
  }
}

/** Why a condition can't be asked of a Property, whether or not that is still there; null when it can. */
export function conditionTrouble(
  property: Property | undefined,
  asked: Pick<ViewCondition, "test" | "value">,
): string | null {
  const fault = conditionFault(property, asked, true);
  return fault && faultInWords(fault);
}

/** Why a condition or a sorting counts for nothing now, as it stands after the name; null when it counts. */
export function skippedBecause(
  setup: Properties,
  asked: ViewCondition | ViewSort,
): { name: string; why: string } | null {
  const property = propertyIn(setup, asked.property);
  if (!property || property.deleted) {
    return {
      name: property?.name ?? t("databases.itsProperty"),
      why: t("databases.skipped.deleted"),
    };
  }
  const noFit = { name: property.name, why: noFitOf(property) };
  if (!("test" in asked)) return isSortable(property) ? null : noFit;
  if (conditionTrouble(property, asked) !== null) return noFit;
  if (
    asksForValue(asked.test) &&
    !isPart(asked.value) &&
    !optionOf(property, String(asked.value))
  ) {
    const value = conditionValueInWords(property, asked.value) ?? "";
    return { name: property.name, why: t("databases.skipped.valueDeleted", { value }) };
  }
  return null;
}
const noFitOf = (property: Property): string => {
  if (property.type !== "formula") return t("databases.skipped.anotherType");
  return isAskable(property) ? t("databases.skipped.givesElse") : t("databases.skipped.broken");
};

/** Whether a condition counts: not one of a deleted Property or value, nor one that has no words to look for yet. */
export const conditionCounts = (setup: Properties, asked: ViewCondition): boolean =>
  !isBlank(asked) && skippedBecause(setup, asked) === null;

/** A View's filter with only the conditions that count. */
export const filtersOf = (setup: Properties, { filters }: Pick<View, "filters">): ViewFilter[] =>
  filtersWhere(filters, (each) => conditionCounts(setup, each));

/** The conditions that count, those in groups too. */
export const conditionsOf = (setup: Properties, view: Pick<View, "filters">): ViewCondition[] =>
  conditionsIn(filtersOf(setup, view));

/** The days a Date is asked for, by the one it is and, for "on", "before" and "after", the one that was picked; null for another test. */
function daysAsked(test: ConditionTest, today: Day, picked: Asked): Condition | null {
  const all = (step: GroupStep, within = today): Condition => {
    const from = stepStart(within, step);
    return { from, to: addDays(nextStep(from, step), -1) };
  };
  switch (test) {
    case "today":
      return { is: today };
    case "before-today":
      return { endsBefore: today };
    case "next-7-days":
      return { from: today, to: addDays(today, 7) };
    case "last-30-days":
      return { from: addDays(today, -30), to: today };
    case "tomorrow":
      return { is: addDays(today, 1) };
    case "this-week":
      return all("week");
    case "next-week":
      return all("week", addDays(today, 7));
    case "last-month":
      return all("month", addDays(stepStart(today, "month"), -1));
    case "this-month":
      return all("month");
    case "next-month":
      return all("month", nextStep(stepStart(today, "month"), "month"));
    case "this-year":
      return all("year");
    case "on":
      return { is: picked };
    case "before":
      return { endsBefore: String(picked) };
    case "after":
      return { beginsAfter: String(picked) };
    default:
      return null;
  }
}

/** What a value has to be that isn't picked. */
const plainly = (test: ConditionTest): Condition => {
  switch (test) {
    case "ticked":
      return { is: true };
    case "filled":
      return { not: null };
    default:
      return { is: null };
  }
};

function holds(
  property: Property,
  { test, value }: ViewCondition,
  held: StoredValue | null,
  { today, page }: Pick<Viewed, "today" | "page">,
): boolean {
  if (test === "this-page") {
    return page !== undefined && Array.isArray(held) && held.includes(page.id);
  }
  if (asksForSprint(test)) {
    const sprint = sprintAsked(property, test);
    return sprint !== undefined && Array.isArray(held) && held.includes(sprint);
  }
  if (asksForNumber(test)) {
    if (typeof held !== "number" || typeof value !== "number") return false;
    if (test === "exactly") return held === value;
    return test === "less-than" ? held < value : held > value;
  }
  if (asksForWords(test)) {
    return (test === "contains") === hasWords(property, held, String(value));
  }
  if (!asksForValue(test)) return fits(held, daysAsked(test, today, value) ?? plainly(test));
  const has = isPart(value)
    ? optionOf(property, held)?.part === value
    : held === value || (Array.isArray(held) && held.includes(String(value)));
  return has === (test === "is");
}

/** Whether a value has these words in it; an address as it is shown, or as it is when it is copied. */
export function hasWords(property: Property, held: StoredValue | null, words: string): boolean {
  if (contains(valueInWords(property, held), words)) return true;
  if (shownType(property) !== "web" || typeof held !== "string") return false;
  const short = siteOf(asLine(words));
  return contains(held, words) || (short !== "" && contains(held, short));
}

/** Whether a text has these words in it, one after the other, as Search tells letters apart. */
export const contains = (text: string, words: string): boolean =>
  fold(asLine(text)).includes(fold(asLine(words)));

/** Whether one condition, which counts, is true for a row that holds these values, with its title (`withTitle`). */
export function holdsIn(
  setup: Properties,
  condition: ViewCondition,
  at: Pick<Viewed, "today" | "page">,
): (values: RowValues) => boolean {
  const property = propertyIn(setup, condition.property)!;
  return (values) => holds(property, condition, values[property.id] ?? null, at);
}

type Fits = (values: RowValues) => boolean;
const joined = (match: View["match"], asked: readonly Fits[]): Fits =>
  match === "all"
    ? (values) => asked.every((isTrue) => isTrue(values))
    : (values) => asked.some((isTrue) => isTrue(values));

/** Whether a row fits a View's filter. */
function fitsIn({ setup, view, ...at }: Omit<Viewed, "valuesOf">): (values: RowValues) => boolean {
  const filters = filtersOf(setup, view);
  if (filters.length === 0) return () => true;
  const one = (condition: ViewCondition) => holdsIn(setup, condition, at);
  return joined(
    view.match,
    filters.map((each) =>
      "filters" in each ? joined(each.match, each.filters.map(one)) : one(each),
    ),
  );
}

// -- sorting

/** Of Pages and files there may be several, whose names say nothing about the row; a Formula has to work. */
export const isSortable = (property: Pick<Property, "type"> & Gives): boolean =>
  unsorted[shownType(property)] === undefined;
const unsorted: Partial<Record<PropertyType, "pages" | "files" | "button" | "broken">> = {
  pages: "pages",
  files: "files",
  button: "button",
  formula: "broken",
};

/** Whether a column can have words that need more than a line. */
export const canWrap = (property: Pick<Property, "type"> & Gives): boolean =>
  wrapping.has(shownType(property));
const wrapping: ReadonlySet<PropertyType | "broken"> = new Set([
  "text",
  "web",
  "choice",
  "tags",
  "pages",
  "files",
]);
/** The columns whose words go on in a next line: the titles' and those of Properties. */
export const wrappedIn = (
  setup: Parameters<typeof titleAndProperties>[0],
  { wrapped }: Pick<View, "wrapped">,
): Property[] =>
  titleAndProperties(setup).filter((each) => wrapped.includes(each.id) && canWrap(each));

function sortFault(property: Property | undefined): ViewFault | null {
  if (!property) return { is: "gone" };
  const is = unsorted[shownType(property)];
  if (!is) return null;
  return is === "broken" ? { is, in: "sorts", property } : { is, property };
}

/** What the two ways to sort by a Property are called: as it is, and the other way round. */
export function sortWays(property: Pick<Property, "type"> & Gives): readonly [string, string] {
  switch (shownType(property)) {
    case "choice":
    case "tags":
    case "status":
      return [t("databases.sortWays.ownOrder"), t("databases.sortWays.otherWay")];
    case "date":
      return [t("databases.sortWays.earliest"), t("databases.sortWays.latest")];
    case "number":
    case "id":
      return [t("databases.sortWays.smallest"), t("databases.sortWays.largest")];
    case "checkbox":
      return [t("databases.sortWays.tickedFirst"), t("databases.sortWays.tickedLast")];
    default:
      return [t("databases.sortWays.aToZ"), t("databases.sortWays.zToA")];
  }
}

/** The sortings that count; without any, the order is the one by hand. */
export const sortsOf = (setup: Properties, { sorts }: Pick<View, "sorts">): ViewSort[] =>
  sorts.filter((each) => skippedBecause(setup, each) === null);

/** The same in every window and on the server, whatever language either is set to. */
const words = new Intl.Collator("en-GB", { numeric: true, sensitivity: "base" });

/** What a row's value sorts by, null for an empty one. */
function sortKey(property: Property): (held?: StoredValue | null) => string | number | null {
  if (shownType(property) === "checkbox") {
    // A Formula can be empty, or have an error; an unticked Checkbox is neither.
    const none = property.type === "formula" ? null : 1;
    return (held) => (held === true ? 0 : held === false ? 1 : none);
  }
  if (hasOptions(property.type)) {
    const at = new Map(optionsOf(property).map(({ id }, index) => [id, index]));
    return (held = null) => {
      const [first] = [heldValue(property, held)].flat();
      return at.get(String(first)) ?? null;
    };
  }
  if (property.type === "web") return (held = null) => valueInWords(property, held) || null;
  if (shownType(property) === "date") {
    return (held) => (typeof held === "string" ? withoutReminder(held) : null);
  }
  return (held) => (typeof held === "number" || typeof held === "string" ? held : null);
}

function byKey(a: string | number | null, b: string | number | null, down: boolean): number {
  if (a === b) return 0;
  // Empty ones come last, whichever way it sorts.
  if (a === null) return 1;
  if (b === null) return -1;
  const order =
    typeof a === "number" && typeof b === "number" ? a - b : words.compare(String(a), String(b));
  return down ? -order : order;
}

/** What a View goes by, to say what it shows. */
export interface Viewed {
  setup: Properties;
  view: Pick<View, "filters" | "match" | "sorts">;
  valuesOf: (rowId: string) => RowValues;
  today: Day;
  /** Where it stands, for a View in a Page's text. */
  page?: ThisPage | undefined;
}

/** What of a row a View goes by besides its values. */
export type RowLooked = Pick<Page, "id" | "title" | "createdAt" | "updatedAt">;

/** The rows that fit a View, sorted as it says. `rows` come in the order by hand, which those that tie keep. */
export function rowsOf<Row extends RowLooked>(
  rows: readonly Row[],
  { setup, view, valuesOf, today, page }: Viewed,
): Row[] {
  const fit = fitsIn({ setup, view, today, page });
  const sorts = sortsOf(setup, view).map(({ property: id, down }) => {
    const property = propertyIn(setup, id)!;
    const keyOf = sortKey(property);
    return {
      id,
      down,
      // Several made within a minute look alike by their values.
      of: isStamp(property)
        ? (row: Row) => (property.type === "created" ? row.createdAt : row.updatedAt)
        : (_: Row, values: RowValues) => keyOf(values[id]),
    };
  });
  const asksTitle = [
    ...conditionsOf(setup, view),
    ...sorts.map(({ id }) => ({ property: id })),
  ].some(({ property }) => property === titleColumn);
  const heldBy = ({ id, title }: Row) =>
    asksTitle ? withTitle(valuesOf(id), title) : valuesOf(id);
  const fitting = rows.filter((row) => fit(heldBy(row)));
  if (sorts.length === 0) return fitting;
  return fitting
    .map((row) => {
      const values = heldBy(row);
      return { row, keys: sorts.map(({ of }) => of(row, values)) };
    })
    .toSorted((a, b) => {
      for (const [index, { down }] of sorts.entries()) {
        const order = byKey(a.keys[index]!, b.keys[index]!, down);
        if (order !== 0) return order;
      }
      return 0;
    })
    .map(({ row }) => row);
}

/** The row the person is at, and all that showed as they came to it. */
export interface Staying {
  id: string;
  among: readonly string[];
}

/**
 * The rows of a View with the one the person is at still where it was, though it
 * may not fit there any more. The others come and go around it.
 */
export function withStaying<Row extends { id: string }>(
  fitting: readonly Row[],
  { id, among }: Staying,
  row: Row | undefined,
): Row[] {
  const at = among.indexOf(id);
  if (!row || at === -1) return [...fitting];
  const others = fitting.filter((each) => each.id !== id);
  const places = new Map(others.map((each, index) => [each.id, index]));
  const above = among.slice(0, at).findLast((each) => places.has(each));
  return others.toSpliced(above === undefined ? 0 : places.get(above)! + 1, 0, row);
}

/**
 * What a new row holds so that it fits where it is made: what a condition names as
 * one exact value. "Before today", "is not" and conditions of which any will do name none.
 * Nor does "this Page" for a Property that links only to rows of a Database this Page isn't in.
 */
export function valuesOfNew(
  setup: Properties,
  view: Pick<View, "filters" | "match">,
  today: Day,
  page?: ThisPage,
): RowValues {
  const values: RowValues = {};
  for (const { property: id, test, value } of surelyAsked(view.match, filtersOf(setup, view))) {
    if (!isSettable(propertyIn(setup, id)!)) continue;
    if (test === "exactly" && typeof value === "number") values[id] = value;
    if (test === "ticked") values[id] = true;
    if (test === "today") values[id] = today;
    if (test === "tomorrow") values[id] = addDays(today, 1);
    if (test === "on" && typeof value === "string") values[id] = value;
    if (test === "this-page" && page) {
      const { linksTo } = propertyIn(setup, id)!;
      if (linksTo === undefined || linksTo === page.parentId) values[id] = [page.id];
    }
    const sprint = asksForSprint(test) ? sprintAsked(propertyIn(setup, id)!, test) : undefined;
    if (sprint !== undefined) values[id] = [sprint];
    if (test !== "is" || typeof value !== "string" || isPart(value)) continue;
    const isTags = propertyIn(setup, id)!.type === "tags";
    values[id] = isTags ? [...new Set([values[id] ?? []].flat() as string[]), value] : value;
  }
  return values;
}

/**
 * The same for one that starts from a Template, which holds `held`: what it holds besides,
 * or null for what it holds no more. Where the View asks for something else, the View wins.
 */
export function valuesOverTemplate(
  setup: Properties,
  view: Pick<View, "filters" | "match">,
  today: Day,
  held: RowValues,
  page?: ThisPage,
): GivenValues {
  const given: GivenValues = {};
  for (const [id, value] of Object.entries(valuesOfNew(setup, view, today, page))) {
    const [before, several] = [held[id], !propertyIn(setup, id)!.single];
    const both = several && Array.isArray(before) && Array.isArray(value);
    given[id] = both ? [...new Set([...before, ...value])] : value;
  }
  const conditions = surelyAsked(view.match, filtersOf(setup, view));
  for (const [id, value] of Object.entries(held)) {
    const property = propertyIn(setup, id);
    if (!property || !isSettable(property) || id in given) continue;
    const fit = (having: StoredValue | null) =>
      conditions.every((each) => each.property !== id || holds(property, each, having, at));
    const at = { today, page };
    if (!fit(value) && fit(settled(property, null))) given[id] = null;
  }
  return given;
}

// -- the Views of a Database

const inOrder = (a: View, b: View) => a.position - b.position || (a.id < b.id ? -1 : 1);

/** In the person's order: the first one opens first. */
export const viewsOf = ({ views }: Views): View[] => views.toSorted(inOrder);

/** What a View asks and shows before anyone says so. */
export const plainView: Omit<ViewSettings, "shown"> = {
  layout: "table",
  by: null,
  folded: [],
  match: "all",
  filters: [],
  sorts: [],
  widths: {},
  wrapped: [],
  on: null,
  groups: null,
  under: null,
  chart: { kind: "bars", running: false },
  gallery: { size: "medium", preview: true },
  calendar: { step: "month" },
  timeline: { until: null, step: "month" },
  tiles: [],
  block: null,
  totals: [],
  colours: [],
  opens: null,
};

export const newView = (
  asked: Partial<ViewSettings> & Pick<View, "name" | "shown">,
  position: number,
  id: string,
): View => ({ id, position, ...plainView, ...asked });

/** What a View has for each of its columns. */
export type ColumnsOf = Pick<View, "shown" | "widths" | "wrapped" | "totals">;

/** What a View shows, how wide and with which totals, with one column changed and the others as they are. */
export function withColumn(
  { shown, widths, wrapped: wrap, totals: were }: ColumnsOf,
  { id, shown: isToShow, before, width, wrapped: isToWrap, total, label }: ViewColumn,
): ColumnsOf {
  const isShown = shown.includes(id);
  const others = shown.filter((each) => each !== id);
  let columns = shown;
  if (isToShow === false) columns = others;
  else if (isShown ? before !== undefined : isToShow) {
    // Another device may have hidden the one it is to stand before.
    const at = before == null ? -1 : others.indexOf(before);
    columns = others.toSpliced(at === -1 ? others.length : at, 0, id);
  }
  const totals =
    total === undefined && label === undefined ? were : withTotal(were, id, { total, label });
  let wrapped = wrap;
  if (isToWrap !== undefined && isToWrap !== wrap.includes(id)) {
    wrapped = isToWrap ? [...wrap, id] : wrap.filter((each) => each !== id);
  }
  if (width === undefined) return { shown: columns, widths, wrapped, totals };
  const { [id]: _was, ...otherWidths } = widths;
  return {
    shown: columns,
    widths: width === null ? otherWidths : { ...widths, [id]: width },
    wrapped,
    totals,
  };
}

/** The one that has this name. */
export const viewNamed = <Named extends { name: string }>(
  name: string,
  { views }: { views: readonly Named[] },
): Named | undefined => oneCalled(views, name);

/** Why a View can't have this name, or null. `own` is the one that is renamed; an empty name is no trouble here. */
export function viewNameTrouble(
  name: string,
  { views }: { views: readonly Pick<View, "id" | "name">[] },
  own?: string,
): string | null {
  if (name.trim().length > maxViewName)
    return t("databases.trouble.nameTooLong", { most: maxViewName });
  const there = takenBy(name, views, own);
  return there ? t("databases.trouble.viewThere", { name: there.name }) : null;
}

/** The name, or with a number behind it the first that none has: "Table 2". */
export function freeViewName(
  name: string,
  setup: { views: readonly Pick<View, "name">[] },
): string {
  let free = name;
  for (let count = 2; viewNamed(free, setup); count += 1) free = `${name} ${count}`;
  return free;
}

/** The position of a View that goes after all others. */
export const viewPositionAtEnd = ({ views }: Views): number =>
  Math.max(-1, ...views.map(({ position }) => position)) + 1;

/** The positions to change so that a View stands in front of another, or with null last. */
export function viewPlaced(setup: Views, id: string, before: string | null): Map<string, number> {
  const all = viewsOf(setup);
  const view = all.find((each) => each.id === id);
  if (!view || before === id) return new Map();
  const others = all.filter((each) => each !== view);
  return placedAmong(others, view, before, inOrder);
}

const isKept = (all: readonly unknown[], asked: object) =>
  all.some((each) => JSON.stringify(each) === JSON.stringify(asked));

type Settings = Pick<View, "filters" | "sorts"> &
  Partial<
    Pick<View, "by" | "on" | "groups" | "under" | "timeline" | "tiles" | "totals" | "colours">
  >;

/**
 * What is wrong with what a View is to be set to, or null. What stands in it already may
 * stay, whatever became of its Property since. `inPage` is for one in a Page's text.
 */
export function viewFault(
  setup: Properties & Partial<Views>,
  was: Settings,
  to: Partial<Settings>,
  inPage = false,
): ViewFault | null {
  if (to.by && to.by !== was.by) {
    const property = propertyIn(setup, to.by);
    if (!property) return { is: "gone" };
    if (!makesColumns(property)) return { is: "columns", property };
  }
  if (to.on && to.on !== was.on) {
    const property = propertyIn(setup, to.on);
    if (!property) return { is: "gone" };
    if (!givesDays(property)) return { is: "days", property };
  }
  const until = to.timeline?.until;
  if (until && until !== was.timeline?.until) {
    const property = propertyIn(setup, until);
    if (!property) return { is: "gone" };
    if (!givesDays(property)) return { is: "days", property };
  }
  const had = conditionsIn(was.filters);
  for (const condition of conditionsIn(to.filters ?? [])) {
    const fault = conditionFault(propertyIn(setup, condition.property), condition, inPage);
    // A View without a Page never had that.
    if (fault && (fault.is === "this-page" || !isKept(had, condition))) return fault;
  }
  for (const rule of to.colours ?? []) {
    const fault = conditionFault(propertyIn(setup, rule.property), rule, inPage);
    if (fault && (fault.is === "this-page" || !isKept(was.colours ?? [], rule))) return fault;
  }
  if (to.groups && !isKept([was.groups], to.groups)) {
    const property = propertyIn(setup, to.groups.property);
    if (!property) return { is: "gone" };
    if (!makesGroups(property)) return { is: "groups", property };
    if (to.groups.step && shownType(property) !== "date") return { is: "step" };
  }
  if (to.under && to.under !== was.under) {
    const property = propertyIn(setup, to.under);
    if (!property) return { is: "gone" };
    if (!makesSubItems(property)) return { is: "under", property };
  }
  const tiled = (to.tiles ?? []).map(({ view }) => view);
  if (new Set(tiled).size < tiled.length) return { is: "tiles" };
  for (const tile of to.tiles ?? []) {
    const isThere = setup.views?.some(({ id }) => id === tile.view);
    if (!isThere && !(was.tiles ?? []).some(({ view }) => view === tile.view)) {
      return { is: "tiles" };
    }
  }
  const totalled = (to.totals ?? []).map(({ property }) => property);
  if (new Set(totalled).size < totalled.length) return { is: "total-twice" };
  for (const each of to.totals ?? []) {
    if (isKept(was.totals ?? [], each)) continue;
    const property = setup.properties.find(({ id }) => id === each.property);
    if (!property && each.property !== titleColumn) return { is: "gone" };
    if (totalsOfColumn(property).includes(each.total)) continue;
    return property ? { is: "total", property } : { is: "total-of-titles" };
  }
  const sorted = (to.sorts ?? []).map(({ property }) => property);
  if (new Set(sorted).size < sorted.length) return { is: "twice" };
  for (const sort of to.sorts ?? []) {
    const fault = sortFault(propertyIn(setup, sort.property));
    if (fault && !isKept(was.sorts, sort)) return fault;
  }
  return null;
}

/** Why a View that is kept with its Database can't be set to this, in a sentence, or null. */
export function viewTrouble(
  setup: Properties & Partial<Views>,
  was: Settings,
  to: Partial<Settings>,
): string | null {
  const fault = viewFault(setup, was, to);
  return fault && faultInWords(fault);
}

/** "Status is not any under Done", for a condition that counts or not. */
export function conditionInWords(setup: Properties, { property: id, test, value }: ViewCondition) {
  const property = propertyIn(setup, id);
  const asks = asksForValue(test) || asksForNumber(test) || asksForDay(test);
  const which = asksForWords(test)
    ? t("common.quoted", { title: String(value ?? "") })
    : property && asks
      ? conditionValueInWords(property, value)
      : null;
  return [property?.name ?? t("databases.deletedProperty"), testInWords(test), which]
    .filter(Boolean)
    .join(" ");
}
