// A View's rows put together by a value of theirs: by a status, by a month, by the Page
// they link to. A table shows the groups one under the other. Which there are, in which
// order, what they are called and what a row holds to stand in one is decided here.

import {
  firstDay,
  noValueColumn,
  type DatabaseSetup,
  type Day,
  type GroupStep,
  type Property,
  type PropertyType,
  type RowValues,
  type StoredValue,
  type View,
  type ViewGroups,
} from "@loom/contract";
import { dayAsText, dayFrom, dayOf } from "@loom/formula";
import { t, weekStart } from "@loom/language";
import { isSettable } from "./buttons.ts";
import { movedTo } from "./dates.ts";
import { addDays, dayInWords, dayWithoutYear, monthInWords } from "./days.ts";
import type { Gives } from "./formulas.ts";
import { hasOptions, optionOf, optionsOf } from "./options.ts";
import { propertiesOf } from "./properties.ts";
import { listIn, shownType } from "./values.ts";
import { sortsOf } from "./views.ts";

type Properties = Pick<DatabaseSetup, "properties">;

const grouping: Partial<Record<PropertyType, true>> = {
  status: true,
  choice: true,
  checkbox: true,
  date: true,
  pages: true,
};

/** Whether rows can be put together by it: each has one of its values at most. */
export const makesGroups = (property: Pick<Property, "type" | "single"> & Gives): boolean => {
  const type = shownType(property);
  if (type === "pages") return property.type === "pages" && property.single === true;
  return grouping[type] === true;
};

/** Those a View can be grouped by, in order. */
export const groupProperties = (setup: Properties): Property[] =>
  propertiesOf(setup).filter(makesGroups);

/** What a View is grouped by before the person says how: a Date by its months. */
export const newGroups = (property: Property): ViewGroups => ({
  property: property.id,
  ...(shownType(property) === "date" ? { step: "month" as const } : {}),
});

export const stepName = (step: GroupStep): string => t(`databases.steps.${step}`);

/** What rows are grouped by. */
export interface GroupedBy {
  by: Property;
  /** Of a Date, and only that has one. */
  step?: GroupStep;
}

/**
 * The Property a View's rows are grouped by, and null where they stand in no groups. `lost`
 * is what it names all the same: that was deleted, or can't make groups any more.
 */
export function groupsFrom(
  { properties }: Properties,
  { groups }: Pick<View, "groups">,
): GroupedBy | { by: null; lost: Property | null } {
  const named = properties.find(({ id }) => id === groups?.property) ?? null;
  if (!named || named.deleted || !makesGroups(named)) return { by: null, lost: named };
  return shownType(named) === "date" ? { by: named, step: groups?.step ?? "month" } : { by: named };
}

/** The first of the days that go together with this one. */
export function stepStart(day: Day, step: GroupStep): Day {
  const at = dayFrom(day);
  if (at === null || step === "day") return day;
  // The first of January 1970 was a Thursday, and a week begins as the person has it.
  if (step === "week") return addDays(day, -((((at + 4 - weekStart()) % 7) + 7) % 7));
  const { year, month } = dayOf(at);
  const first = step === "year" ? 1 : step === "quarter" ? month - ((month - 1) % 3) : month;
  return firstOf(year, first);
}

/** The start of the days that come after those. */
export function nextStep(start: Day, step: GroupStep): Day {
  if (step === "day") return addDays(start, 1);
  if (step === "week") return addDays(start, 7);
  const { year, month } = dayOf(dayFrom(start)!);
  if (step === "year") return firstOf(year + 1, 1);
  const next = month + (step === "quarter" ? 3 : 1);
  return next > 12 ? firstOf(year + 1, next - 12) : firstOf(year, next);
}

const firstOf = (year: number, month: number): Day =>
  `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-01`;

/** "Tomorrow", "28 Dec to 3 Jan", "December 2026", "Q4 2026", "2026" */
export function stepInWords(start: Day, step: GroupStep, today?: Day): string {
  if (step === "day") return dayInWords(start, today);
  const { year, month } = dayOf(dayFrom(start)!);
  if (step === "year") return String(year);
  if (step === "quarter") return `Q${(month + 2) / 3} ${year}`;
  if (step === "month") return monthInWords(start);
  const [from, to] = [dayFrom(start)!, dayFrom(start)! + 6].map((at) => dayAsText(at));
  // One "Today" or "Friday" would say nothing of the week around it.
  return t("days.fromTo", { from: dayWithoutYear(from!), to: dayInWords(to!) });
}

/** What a group is called and by. */
export interface NamedGroup {
  /** The option's or the Page's id, "true" or "false", the first of its days, or `noValueColumn`. */
  id: string;
  name: string;
  /** What a row holds to stand in it; undefined where no single value says so. */
  value?: StoredValue | null;
}

export interface Group<Row> extends NamedGroup {
  rows: Row[];
}

export interface Around {
  today?: Day | undefined;
  /** What a Page is called. */
  titleOf?: ((pageId: string) => string) | undefined;
}

/** The group of a row that holds this. */
export function groupOf({ by, step }: GroupedBy, held: StoredValue | null | undefined): string {
  switch (shownType(by)) {
    case "status":
    case "choice":
      return optionOf(by, held ?? null)?.id ?? noValueColumn;
    case "checkbox":
      // One that isn't ticked is empty, but a Formula can be neither.
      if (by.type === "formula" && typeof held !== "boolean") return noValueColumn;
      return String(held === true);
    case "date": {
      const day = firstDay(held);
      return day === null ? noValueColumn : stepStart(day, step ?? "month");
    }
    default:
      return listIn(held)[0] ?? noValueColumn;
  }
}

/**
 * What a row holds that is made in a group: what the group stands for, and of several days
 * today where it is one of them, else the first. Undefined where a Formula says which it is in.
 */
export function valueOfNew(
  { by, step = "month" }: GroupedBy,
  { id, value }: NamedGroup,
  today: Day,
): StoredValue | null | undefined {
  if (value !== undefined || by.type !== "date") return value;
  return stepStart(today, step) === id ? today : id;
}

/** What a row holds that is put into a group: on another day a Date keeps its time and its end. */
export const valuePutInto = (
  { type }: Pick<Property, "type">,
  held: StoredValue | null,
  value: StoredValue | null,
): StoredValue | null =>
  type === "date" && typeof held === "string" && typeof value === "string"
    ? movedTo(held, value)
    : value;

/**
 * The groups a row can be put into, those without rows too where they can be told without:
 * the values of a Choice or a Status, both of a Checkbox, else those that are there.
 */
export function groupsToPutInto(from: GroupedBy, there: readonly NamedGroup[]): NamedGroup[] {
  const { by } = from;
  const ids = hasOptions(by.type)
    ? [...optionsOf(by).map(({ id }) => id), noValueColumn]
    : by.type === "checkbox"
      ? ["true", "false"]
      : null;
  const all = ids?.map((id) => groupNamed(from, id, {})) ?? there;
  return all.filter(({ value }) => value !== undefined);
}

/** What stands for a group, whichever rows are in it. */
export function groupNamed(from: GroupedBy, id: string, { today, titleOf }: Around): NamedGroup {
  const { by, step = "month" } = from;
  const type = shownType(by);
  const given = <Value extends StoredValue | null>(value: Value) =>
    isSettable(by) ? { value } : {};
  if (type === "checkbox" && id !== noValueColumn) {
    return id === "true"
      ? { id, name: by.name, ...given(true) }
      : { id, name: t("databases.unticked", { property: by.name }), ...given(null) };
  }
  if (id === noValueColumn) {
    // A Task always has a status.
    return {
      id,
      name: t("databases.without", { property: by.name }),
      ...(type === "status" ? {} : given(null)),
    };
  }
  if (type === "date") {
    return { id, name: stepInWords(id, step, today), ...(step === "day" ? given(id) : {}) };
  }
  if (type === "pages") return { id, name: titleOf?.(id) || t("common.untitled"), ...given([id]) };
  return { id, name: optionOf(by, id)?.name ?? "", ...given(id) };
}

/**
 * The groups that have rows, each with its rows in the order they come. Options stand in the
 * person's order, days from the earliest, Pages by title, and those without a value last. A
 * View that sorts by the same Property the other way round has its groups so too.
 */
export function groupsOf<Row extends { id: string }>(
  rows: readonly Row[],
  from: GroupedBy,
  {
    valuesOf,
    setup,
    view,
    ...around
  }: Around & {
    valuesOf: (rowId: string) => RowValues;
    setup: Properties;
    view: Pick<View, "sorts">;
  },
): Group<Row>[] {
  const { by } = from;
  const found = Map.groupBy(rows, ({ id }) => groupOf(from, valuesOf(id)[by.id]));
  const groups = [...found].map(([id, its]) => ({ ...groupNamed(from, id, around), rows: its }));
  const [first] = sortsOf(setup, view);
  const turned = first?.property === by.id && first.down ? -1 : 1;
  const placeOf = placesOf(by);
  return groups.toSorted((a, b) => {
    if (a.id === noValueColumn || b.id === noValueColumn) {
      return Number(a.id === noValueColumn) - Number(b.id === noValueColumn);
    }
    return turned * placeOf(a, b);
  });
}

const words = new Intl.Collator("en-GB", { numeric: true, sensitivity: "base" });

function placesOf(by: Property): (a: NamedGroup, b: NamedGroup) => number {
  switch (shownType(by)) {
    case "date":
      return (a, b) => (a.id < b.id ? -1 : 1);
    case "checkbox":
      // Ticked first, as they are sorted.
      return (a) => (a.id === "true" ? -1 : 1);
    case "pages":
      return (a, b) => words.compare(a.name, b.name) || (a.id < b.id ? -1 : 1);
    default: {
      const at = new Map(optionsOf(by).map(({ id }, index) => [id, index]));
      return (a, b) => at.get(a.id)! - at.get(b.id)!;
    }
  }
}

/** Why a View can't be grouped so, as it stands after the Property's name; null when it can. */
export function skippedGroups(
  setup: Properties,
  view: Pick<View, "groups">,
): { name: string; why: string } | null {
  if (!view.groups) return null;
  const from = groupsFrom(setup, view);
  if (from.by) return null;
  const { lost } = from;
  return lost && !lost.deleted
    ? { name: lost.name, why: t("databases.skipped.noGroups") }
    : {
        name: lost?.name ?? t("databases.skipped.wasGroupedBy"),
        why: t("databases.skipped.groupsDeleted"),
      };
}
