// Which days a Template makes rows for, and what follows from that for those it made
// (docs/adr/0011). What today is, and which rows there are, is the caller's to say.

import {
  firstDay,
  lastDay,
  longestAhead,
  type DatabaseSetup,
  type Day,
  type Property,
  type Repeat,
  type RowValues,
  type StoredValue,
} from "@loom/contract";
import { dayAsText, dayFrom, dayOf, sameName } from "@loom/formula";
import { t, listed } from "@loom/language";
import { isSettable } from "./buttons.ts";
import { isDaySettable } from "./calendars.ts";
import type { Gives } from "./formulas.ts";
import { optionNamed, optionOf } from "./options.ts";
import { isMirror, propertiesOf } from "./properties.ts";
import { isStamp, plansDays, shownType } from "./values.ts";
import { dueDateOf } from "./tasks.ts";
import { addDays, dayInWords, dayWithoutYear, weekdayNames } from "./days.ts";

export const repeatOf = (
  { repeats = [] }: Pick<DatabaseSetup, "repeats">,
  templateId: string,
): Repeat | null => {
  const found = repeats.find(({ template }) => template === templateId);
  if (!found) return null;
  const { template: _of, ...repeat } = found;
  return repeat;
};

/** A setup in which this Template repeats like this, or with null no more. */
export function withRepeat(
  { repeats = [], ...setup }: DatabaseSetup,
  template: string,
  to: Repeat | null,
): DatabaseSetup {
  const others = repeats.filter((each) => each.template !== template);
  const now = to ? [...others, { ...to, template }] : others;
  return now.length > 0 ? { ...setup, repeats: now } : setup;
}

// -- the days

/** From 1970 on a Monday is every seventh of these. */
const weekOf = (at: number) => Math.floor((at + 3) / 7);
const weekdayOf = (at: number) => ((((at + 3) % 7) + 7) % 7) + 1;

const firstOf = (month: number): number => {
  const [year, ofYear] = [Math.floor(month / 12), (month % 12) + 1];
  return dayFrom(`${String(year).padStart(4, "0")}-${String(ofYear).padStart(2, "0")}-01`)!;
};
/** A day of a month, or its last one where it has no such day. The months are counted from year 0. */
function inMonth(month: number, day: number): number {
  const [first, next] = [firstOf(month), firstOf(month + 1)];
  return Math.min(first + day - 1, next - 1);
}
const monthOf = (at: number) => {
  const { year, month } = dayOf(at);
  return year * 12 + month - 1;
};
/** Nothing is planned after it. */
const lastYear = 9000;

/**
 * Its days in their order, each as a number. What is counted, a week or a month, is counted
 * from the first one that has such a day: "every other Thursday" from a Friday on begins
 * with the Thursday after it.
 */
function* daysOf({ every, unit, weekdays, monthday, from }: Repeat): Generator<number> {
  const start = dayFrom(from)!;
  const { day, year } = dayOf(start);
  if (year > lastYear) return;
  const end = dayFrom(`${lastYear}-12-31`)!;
  if (unit === "day") {
    for (let at = start; at <= end; at += every) yield at;
    return;
  }
  if (unit === "week") {
    const on = (weekdays ?? [weekdayOf(start)]).toSorted((a, b) => a - b);
    const first = Array.from({ length: 7 }, (_, index) => start + index).find((at) =>
      on.includes(weekdayOf(at)),
    )!;
    for (let week = weekOf(first); week * 7 <= end; week += every) {
      for (const weekday of on) if (week * 7 + weekday - 4 >= start) yield week * 7 + weekday - 4;
    }
    return;
  }
  const on = unit === "month" ? (monthday ?? day) : day;
  const steps = unit === "month" ? every : every * 12;
  const month = monthOf(start);
  for (let at = inMonth(month, on) < start ? month + 1 : month; ; at += steps) {
    if (at >= lastYear * 12) return;
    yield inMonth(at, on);
  }
}

/** The days it is planned for from one to another, both included. */
export function plannedDays(repeat: Repeat, from: Day, to: Day): Day[] {
  const [first, last] = [dayFrom(from)!, dayFrom(earlier(to, repeat.until))!];
  const days: Day[] = [];
  for (const at of daysOf(repeat)) {
    if (at > last) break;
    if (at >= first) days.push(dayAsText(at));
  }
  return days;
}

/** The next so many days from `from` on: fewer where it ends before. */
export function nextDays(repeat: Repeat, from: Day, count: number): Day[] {
  const [first, last] = [dayFrom(from)!, repeat.until && dayFrom(repeat.until)!];
  const days: Day[] = [];
  for (const at of daysOf(repeat)) {
    if (days.length === count || (last && at > last)) break;
    if (at >= first) days.push(dayAsText(at));
  }
  return days;
}

const earlier = (a: Day, b: Day | undefined) => (b !== undefined && b < a ? b : a);

// -- what follows for its rows

/** What became of the row that was made for a day. */
export interface RepeatedRow {
  day: Day;
  /**
   * "away" is in the Trash because its day wasn't planned any more. "theirs" is a row that
   * was there before, or that someone took back from there: it stands for its day, and
   * nothing follows for it.
   */
  state: "made" | "away" | "theirs";
  /** Whether its Page is there, in the Trash, or gone for good. */
  page: "there" | "trash" | "gone";
  /** Whether anyone changed it since. */
  isChanged: boolean;
}

export interface BroughtInLine {
  make: Day[];
  /** Out of the Trash. */
  bringBack: Day[];
  /** Into the Trash. */
  letGo: Day[];
  /** Are "theirs" from now on. */
  leave: Day[];
}

/**
 * What brings a Template's rows in line with its repeat; null for one without. `lookedOn`
 * is the day this was asked last: what was planned since then was missed while Loom was
 * off, or while its Database was in the Trash. Before that nothing is made up for, so a
 * repeat that is new or another one begins today, whenever it is said to have begun.
 */
export function broughtInLine(
  repeat: Repeat | null,
  today: Day,
  lookedOn: Day | null,
  rows: readonly RepeatedRow[],
): BroughtInLine {
  const since = lookedOn === null ? today : earlier(today, addDays(lookedOn, 1));
  const planned = new Set(repeat ? plannedDays(repeat, since, addDays(today, repeat.ahead)) : []);
  const known = new Map(rows.map((row) => [row.day, row]));
  const did: BroughtInLine = { make: [], bringBack: [], letGo: [], leave: [] };
  for (const { day, state, page, isChanged } of rows) {
    if (state === "away" && page === "there") did.leave.push(day);
    else if (state === "away" && page === "trash" && planned.has(day)) did.bringBack.push(day);
    else if (state !== "made" || page !== "there" || isChanged) continue;
    else if (day >= today && !planned.has(day)) did.letGo.push(day);
  }
  for (const day of planned) {
    const row = known.get(day);
    if (!row || (row.state === "away" && row.page === "gone")) did.make.push(day);
  }
  return did;
}

// -- one for each row of another Database

/** Properties, and what the Formulas among them give (`withGives`). */
type Properties = { properties: readonly (Property & Gives)[] };

/** What a repeat for each row of another Database goes by there. */
export interface Each {
  /** Links a row to the one it is for. */
  by: Property;
  /** What a row takes over, from which Property there. */
  takes: { to: Property; from: Property & Gives }[];
}

const thereIn = <Setup extends Properties>({ properties }: Setup, id: string) =>
  properties.find((each) => each.id === id && !each.deleted) as
    | Setup["properties"][number]
    | undefined;

/** The Database whose rows a repeat is for, as long as its Property links to one. */
export const eachIn = (setup: Properties, { each }: Pick<Repeat, "each">): string | undefined => {
  const by = each && thereIn(setup, each.by);
  return by?.type === "pages" && !isMirror(by) ? by.linksTo : undefined;
};

/**
 * What it goes by, or why that can't work. `there` is the Database `eachIn` names. What is
 * taken over but isn't there any more is left out, as the rest goes on without it.
 */
export function eachOf(
  setup: Properties,
  repeat: Pick<Repeat, "each">,
  there: Properties | undefined,
): Each | { trouble: string } {
  const { each } = repeat;
  const by = each && thereIn(setup, each.by);
  if (!by || eachIn(setup, repeat) === undefined) {
    return { trouble: t("repeats.trouble.onlyLinks") };
  }
  if (!there) return { trouble: t("repeats.trouble.databaseGone") };
  for (const id of [each.begins, each.ends]) {
    const property = id === undefined ? undefined : thereIn(there, id);
    if (id !== undefined && (!property || !plansDays(property))) {
      return {
        trouble: t("repeats.trouble.onlyDates"),
      };
    }
  }
  const takes = (each.takes ?? []).flatMap(({ property, from: id }) => {
    const [to, from] = [thereIn(setup, property), thereIn(there, id)];
    return to && from && canTake(to, from) && to.id !== by.id ? { to, from } : [];
  });
  return { by, takes };
}

const isOneOption = (type: string) => type === "choice" || type === "status";
/** Whether a row can take over the value for one Property from another one. */
export function canTake(to: Property, from: Property & Gives): boolean {
  const [its, theirs] = [to.type, shownType(from)];
  if (!isSettable(to) || isStamp(from) || isMirror(from)) return false;
  return its === theirs || (isOneOption(its) && isOneOption(theirs));
}

/** The value for one Property from another one: options go by their names. Null for none. */
export function takenValue(
  to: Property,
  from: Property & Gives,
  value: StoredValue | null | undefined,
): StoredValue | null {
  if (value === null || value === undefined) return null;
  const called = (id: StoredValue) => optionNamed(to, optionOf(from, id)?.name ?? "")?.id;
  if (isOneOption(to.type)) return called(value) ?? null;
  if (to.type === "pages" && Array.isArray(value) && to.single) return value.slice(0, 1);
  if (to.type !== "tags" || !Array.isArray(value)) return value;
  const tags = value.flatMap((id) => called(id) ?? []);
  return tags.length > 0 ? tags : null;
}

/**
 * The repeat for one of those rows, by the days it holds; null for one that doesn't say when
 * it begins, or that ends before.
 */
export function repeatFor({ each, ...repeat }: Repeat, held: RowValues): Repeat | null {
  const its = (id: string | undefined) => (id === undefined ? undefined : held[id]);
  const from = each?.begins === undefined ? repeat.from : (firstDay(its(each.begins)) ?? undefined);
  if (from === undefined) return null;
  const ends = lastDay(its(each?.ends)) ?? undefined;
  const until = ends === undefined ? repeat.until : earlier(ends, repeat.until);
  if (until !== undefined && until < from) return null;
  return tidyRepeat({ ...repeat, from, ...(until === undefined ? {} : { until }) });
}

/** What of both Databases has the same name and can be taken over, for a repeat that begins as this. */
export function sameNamed(
  setup: Pick<DatabaseSetup, "properties">,
  there: Properties,
  { each, date }: Pick<Repeat, "each" | "date">,
): { to: Property; from: Property & Gives }[] {
  return propertiesOf(setup).flatMap((to) => {
    if (to.id === each?.by || to.id === date) return [];
    const from = there.properties.find(
      (other) => !other.deleted && sameName(other.name, to.name) && canTake(to, other),
    );
    return from ? { to, from } : [];
  });
}

/** What the Properties are called that a repeat for each row of another Database goes by. */
export interface RepeatNames {
  by?: string | undefined;
  begins?: string | undefined;
  ends?: string | undefined;
}
export function repeatNames(
  { each }: Pick<Repeat, "each">,
  setup: Properties,
  there?: Properties,
): RepeatNames {
  const named = (of: Properties | undefined, id: string | undefined) =>
    of?.properties.find((property) => property.id === id)?.name;
  return {
    by: named(setup, each?.by),
    begins: named(there, each?.begins),
    ends: named(there, each?.ends),
  };
}

// -- setting one up

/** What one begins as: each month from this day on, into the due date or else the first Date there is. */
export function newRepeat(setup: Pick<DatabaseSetup, "properties" | "dueDate">, from: Day): Repeat {
  // What a Formula gives can't be set.
  const settable = propertiesOf(setup).filter(isDaySettable);
  const date = settable.find(({ id }) => id === dueDateOf(setup)?.id) ?? settable[0];
  const repeat: Repeat = { every: 1, unit: "month", from, ahead: 0 };
  return tidyRepeat(date ? { ...repeat, date: date.id } : repeat);
}

/**
 * What it has to say for its unit, and no more: taken from its first day where it doesn't,
 * unless each row it is for has a first day of its own.
 */
export function tidyRepeat({ weekdays, monthday, ...repeat }: Repeat): Repeat {
  const from = dayFrom(repeat.from)!;
  if (repeat.each?.begins !== undefined) {
    if (repeat.unit === "week" && weekdays) {
      return { ...repeat, weekdays: [...new Set(weekdays)].toSorted((a, b) => a - b) };
    }
    return repeat.unit === "month" && monthday !== undefined ? { ...repeat, monthday } : repeat;
  }
  if (repeat.unit === "week") {
    const on = [...new Set(weekdays ?? [weekdayOf(from)])].toSorted((a, b) => a - b);
    return { ...repeat, weekdays: on };
  }
  return repeat.unit === "month" ? { ...repeat, monthday: monthday ?? dayOf(from).day } : repeat;
}

/** What is wrong with one for this Database, or null. `there` is the one that `eachIn` names. */
export function repeatTrouble(
  { properties }: Properties,
  repeat: Repeat,
  there?: Properties,
): string | null {
  const { from, until, date, each } = repeat;
  if (each) {
    const its = eachOf({ properties }, repeat, there);
    if ("trouble" in its) return its.trouble;
    if (its.takes.length < (each.takes?.length ?? 0)) {
      return t("repeats.trouble.sameType");
    }
    if ([each.by, ...its.takes.map(({ to }) => to.id)].includes(date ?? "")) {
      return t("repeats.trouble.dateTaken");
    }
  }
  if (each?.begins === undefined) {
    if (until !== undefined && until < from) return t("repeats.trouble.endsBefore");
    if (nextDays(repeat, from, 1).length === 0) return t("repeats.trouble.noDay");
  }
  if (date === undefined) return null;
  const property = properties.find(({ id, deleted }) => id === date && !deleted);
  if (!property) return t("databases.trouble.noProperty");
  return property.type === "date" ? null : t("repeats.trouble.onlyADate");
}

/** The Date a repeat fills in, as long as it is there. */
export const repeatDateOf = (
  { properties }: Pick<DatabaseSetup, "properties">,
  { date }: Pick<Repeat, "date">,
): Property | undefined =>
  properties.find(({ id, type, deleted }) => id === date && type === "date" && !deleted);

/** The common answers to how long before its day a row is made. */
const commonAheads = [
  { days: 0, called: "onDay" },
  { days: 7, called: "week" },
  { days: 30, called: "month" },
  { days: 91, called: "quarter" },
  { days: 182, called: "halfYear" },
  { days: longestAhead, called: "year" },
] as const;

/** Those, and `days` among them where it is another one. */
export function aheads(days: number): { days: number; name: string }[] {
  const common = commonAheads.map((each) => ({
    days: each.days,
    name: t(`repeats.before.${each.called}`),
  }));
  if (common.some((each) => each.days === days)) return common;
  const its = { days, name: t("repeats.before.days", { many: days }) };
  return [...common, its].toSorted((a, b) => a.days - b.days);
}

function aheadInWords(days: number): string {
  const common = commonAheads.find((each) => each.days === days);
  if (common && common.called !== "onDay") return t(`repeats.ahead.${common.called}`);
  if (days % 7 === 0) return t("repeats.ahead.weeks", { many: days / 7 });
  return days === 1 ? t("repeats.ahead.day") : t("repeats.ahead.days", { many: days });
}

/** "1st", "22nd" */
export const ordinal = (day: number): string => t("repeats.nth", { count: day, ordinal: true });

/**
 * "every month on the 1st, a year ahead", or "every month, for each Contract, from its Start".
 * That it begins later is said only with `today`; without that days are said whole.
 */
export function repeatInWords(repeat: Repeat, today?: Day, names: RepeatNames = {}): string {
  const { every, unit, weekdays, monthday, from, until, ahead, each } = tidyRepeat(repeat);
  const hasItsOwn = each?.begins !== undefined;
  const { day } = dayOf(dayFrom(from)!);
  const on = {
    day: () => [],
    week: () => {
      const all = weekdayNames();
      return [
        t("repeats.onWeekdays", { days: listed((weekdays ?? []).map((at) => all[at - 1]!)) }),
      ];
    },
    month: () => [
      monthday === 31
        ? t("repeats.onLastDay")
        : t("repeats.onDay", { day: ordinal(monthday ?? day) }),
    ],
    // Any leap year will do.
    year: () => [t("repeats.onDate", { date: dayWithoutYear(`2028-${from.slice(5)}`) })],
  }[unit];
  const isOnItsOwn = hasItsOwn && weekdays === undefined && monthday === undefined;
  return [
    [t(`repeats.every.${unit}`, { count: every }), ...(isOnItsOwn ? [] : on())].join(" "),
    ...(each
      ? [names.by === undefined ? t("repeats.forEachRow") : t("repeats.forEach", { by: names.by })]
      : []),
    ...(hasItsOwn
      ? [
          names.begins === undefined
            ? t("repeats.fromItsBegin")
            : t("repeats.fromIts", { property: names.begins }),
        ]
      : []),
    ...(each?.ends === undefined
      ? []
      : [
          names.ends === undefined
            ? t("repeats.untilItsEnd")
            : t("repeats.untilIts", { property: names.ends }),
        ]),
    ...(!hasItsOwn && today !== undefined && from > today
      ? [t("repeats.from", { day: dayInWords(from, today) })]
      : []),
    ...(until === undefined ? [] : [t("repeats.until", { day: dayInWords(until, today) })]),
    ...(ahead === 0 ? [] : [aheadInWords(ahead)]),
  ].join(", ");
}
