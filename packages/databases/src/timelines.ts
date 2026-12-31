// A View as a timeline: a bar for each row from the day it begins to the day it ends, over
// one stretch of time: a week, a month, a quarter or a year. What begins them says
// `daysFrom`, as in a calendar.

import {
  lastDay,
  spanOf,
  type DatabaseSetup,
  type Day,
  type Property,
  type RowValues,
  type TimelineStep,
  type ViewSettings,
} from "@loom/contract";
import { dayFrom, dayOf } from "@loom/formula";
import { t } from "@loom/language";
import { addDays, dayInWords, dayWithoutYear, shortMonth } from "./days.ts";
import { nextStep, stepStart } from "./groups.ts";
import { givesDays } from "./values.ts";

/** The Property that says when a timeline's rows end; null where none does, or no longer. */
export function untilOf(
  { properties }: Pick<DatabaseSetup, "properties">,
  { timeline }: Pick<ViewSettings, "timeline">,
): Property | null {
  const named = properties.find(({ id }) => id === timeline.until);
  return named && !named.deleted && givesDays(named) ? named : null;
}

/** From one day to another, both of them in it. */
export interface Span {
  from: Day;
  to: Day;
}

/** How many days it is long. */
export const daysIn = ({ from, to }: Span): number => dayFrom(to)! - dayFrom(from)! + 1;

/**
 * The days a row is on, to the end that its Date has, or that `until` says instead: the one
 * it begins on alone where it has none, or one before that.
 */
function daysOf(values: RowValues, on: Property, until: Property | null): Span | null {
  const span = spanOf(values[on.id]);
  if (!span) return null;
  const { from, to: own } = span;
  const to = (until && lastDay(values[until.id])) ?? own;
  return { from, to: to > from ? to : from };
}

export interface OnTimeline<Row> {
  /** Those with a day in the stretch, in the order they came in. */
  shown: { row: Row; span: Span }[];
  /** The days nearest to the stretch that others are on, and how many those are. */
  before: { count: number; nearest: Day } | null;
  after: { count: number; nearest: Day } | null;
  /** Those that begin on no day. */
  none: Row[];
}

export function onTimeline<Row extends { id: string }>(
  rows: readonly Row[],
  {
    on,
    until,
    valuesOf,
    stretch,
  }: {
    on: Property;
    until: Property | null;
    valuesOf: (rowId: string) => RowValues;
    stretch: Span;
  },
): OnTimeline<Row> {
  const placed: OnTimeline<Row> = { shown: [], before: null, after: null, none: [] };
  for (const row of rows) {
    const span = daysOf(valuesOf(row.id), on, until);
    if (!span) {
      placed.none.push(row);
    } else if (span.to < stretch.from) {
      const { count = 0, nearest = span.to } = placed.before ?? {};
      placed.before = { count: count + 1, nearest: span.to > nearest ? span.to : nearest };
    } else if (span.from > stretch.to) {
      const { count = 0, nearest = span.from } = placed.after ?? {};
      placed.after = { count: count + 1, nearest: span.from < nearest ? span.from : nearest };
    } else {
      placed.shown.push({ row, span });
    }
  }
  return placed;
}

/** Where a row's bar stands in the stretch, in shares of its width, and at which end it goes on. */
export function placeOf(
  { from, to }: Span,
  stretch: Span,
): { at: number; long: number; isFromBefore: boolean; goesOn: boolean } {
  const all = daysIn(stretch);
  const seen = {
    from: from < stretch.from ? stretch.from : from,
    to: to > stretch.to ? stretch.to : to,
  };
  return {
    at: (daysIn({ from: stretch.from, to: seen.from }) - 1) / all,
    long: daysIn(seen) / all,
    isFromBefore: from < stretch.from,
    goesOn: to > stretch.to,
  };
}

/** The same days later or earlier, or with one of its ends there. It is a day long at least. */
export function movedBy({ from, to }: Span, days: number, part: "all" | keyof Span): Span {
  if (part === "all") return { from: addDays(from, days), to: addDays(to, days) };
  const next = addDays(part === "from" ? from : to, days);
  return part === "from"
    ? { from: next > to ? to : next, to }
    : { from, to: next < from ? from : next };
}

/** "28 Dec to 3 Jan", or its one day. */
export const spanInWords = ({ from, to }: Span, today?: Day): string =>
  from === to
    ? dayInWords(from, today)
    : t("days.fromTo", { from: dayInWords(from, today), to: dayInWords(to, today) });

export interface Tick {
  day: Day;
  /** Empty where there is no room for all of them. */
  label: string;
}

/** What stands over a stretch: its days, the weeks of a quarter or the months of a year. */
export function ticksOf(stretch: Span, step: TimelineStep, isNarrow: boolean): Tick[] {
  const each = step === "year" ? "month" : step === "quarter" ? "week" : "day";
  const isNamed = (day: Day, nth: number) => {
    // The last week of a quarter may be cut to a day or two.
    if (step === "quarter" && daysIn({ from: day, to: stretch.to }) < 5) return false;
    return (
      !isNarrow || step === "year" || step === "week" || nth % (step === "month" ? 7 : 3) === 0
    );
  };
  const ticks: Tick[] = [];
  // The week a quarter begins in may have begun before it.
  let day = stepStart(stretch.from, each);
  if (day < stretch.from) day = nextStep(day, each);
  for (let nth = 0; day <= stretch.to; nth += 1, day = nextStep(day, each)) {
    ticks.push({ day, label: isNamed(day, nth) ? tickInWords(day, step) : "" });
  }
  return ticks;
}

function tickInWords(day: Day, step: TimelineStep): string {
  if (step === "year") return shortMonth(day);
  return step === "quarter" ? dayWithoutYear(day) : String(dayOf(dayFrom(day)!).day);
}
