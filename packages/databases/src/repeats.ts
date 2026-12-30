// Which days a Template makes rows for, and what follows from that for those it made
// (docs/adr/0011). What today is, and which rows there are, is the caller's to say.

import {
  longestAhead,
  type DatabaseSetup,
  type Day,
  type Property,
  type Repeat,
} from "@loom/contract";
import { dayAsText, dayFrom, dayOf } from "@loom/formula";
import { isDaySettable } from "./calendars.ts";
import { propertiesOf } from "./properties.ts";
import { dueDateOf } from "./tasks.ts";
import { addDays, dayInWords, weekdayNames } from "./days.ts";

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

// -- setting one up

/** What one begins as: each month from this day on, into the due date or else the first Date there is. */
export function newRepeat(setup: Pick<DatabaseSetup, "properties" | "dueDate">, from: Day): Repeat {
  // What a Formula gives can't be set.
  const settable = propertiesOf(setup).filter(isDaySettable);
  const date = settable.find(({ id }) => id === dueDateOf(setup)?.id) ?? settable[0];
  const repeat: Repeat = { every: 1, unit: "month", from, ahead: 0 };
  return tidyRepeat(date ? { ...repeat, date: date.id } : repeat);
}

/** What it has to say for its unit, taken from its first day where it doesn't, and no more. */
export function tidyRepeat({ weekdays, monthday, ...repeat }: Repeat): Repeat {
  const from = dayFrom(repeat.from)!;
  if (repeat.unit === "week") {
    const on = [...new Set(weekdays ?? [weekdayOf(from)])].toSorted((a, b) => a - b);
    return { ...repeat, weekdays: on };
  }
  return repeat.unit === "month" ? { ...repeat, monthday: monthday ?? dayOf(from).day } : repeat;
}

/** What is wrong with one for this Database, or null. */
export function repeatTrouble(
  { properties }: Pick<DatabaseSetup, "properties">,
  { from, until, date, ...repeat }: Repeat,
): string | null {
  if (until !== undefined && until < from) return "It would end before it begins.";
  if (nextDays({ from, until, ...repeat } as Repeat, from, 1).length === 0) {
    return "There is no such day before it ends.";
  }
  if (date === undefined) return null;
  const property = properties.find(({ id, deleted }) => id === date && !deleted);
  if (!property) return "There's no such Property in this Database any more.";
  return property.type === "date" ? null : "Only a Date can say which day a row is for.";
}

/** The Date a repeat fills in, as long as it is there. */
export const repeatDateOf = (
  { properties }: Pick<DatabaseSetup, "properties">,
  { date }: Pick<Repeat, "date">,
): Property | undefined =>
  properties.find(({ id, type, deleted }) => id === date && type === "date" && !deleted);

/** The common answers to how long before its day a row is made. */
export const aheads: readonly { days: number; name: string }[] = [
  { days: 0, name: "On its day" },
  { days: 7, name: "A week before" },
  { days: 30, name: "A month before" },
  { days: 91, name: "3 months before" },
  { days: 182, name: "Half a year before" },
  { days: longestAhead, name: "A year before" },
];

const aheadInWords = (days: number): string => {
  const common = aheads.find((each) => each.days === days);
  if (common) return common.name.replace("before", "ahead").toLowerCase();
  if (days % 7 === 0) return `${days / 7} weeks ahead`;
  return days === 1 ? "a day ahead" : `${days} days ahead`;
};

/** "1st", "22nd" */
export function ordinal(day: number): string {
  const [last, isTeen] = [day % 10, Math.floor(day / 10) === 1];
  const end = isTeen ? "th" : last === 1 ? "st" : last === 2 ? "nd" : last === 3 ? "rd" : "th";
  return `${day}${end}`;
}

const listed = (words: readonly string[]) =>
  words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;

/**
 * "every month on the 1st, a year ahead". That it begins later is said only with `today`;
 * without that days are said whole.
 */
export function repeatInWords(repeat: Repeat, today?: Day): string {
  const { every, unit, weekdays, monthday, from, until, ahead } = tidyRepeat(repeat);
  const { month, day } = dayOf(dayFrom(from)!);
  const on = {
    day: "",
    week: ` on ${listed((weekdays ?? []).map((at) => weekdayNames[at - 1]!))}`,
    month: monthday === 31 ? " on the last day" : ` on the ${ordinal(monthday ?? day)}`,
    // Any leap year will do.
    year: ` on ${dayInWords(`2028-${from.slice(5)}`, `2028-${month > 6 ? "01" : "12"}-15`)}`,
  }[unit];
  return [
    `every ${every === 1 ? unit : `${every} ${unit}s`}${on}`,
    ...(today !== undefined && from > today ? [`from ${dayInWords(from, today)}`] : []),
    ...(until === undefined ? [] : [`until ${dayInWords(until, today)}`]),
    ...(ahead === 0 ? [] : [aheadInWords(ahead)]),
  ].join(", ");
}
