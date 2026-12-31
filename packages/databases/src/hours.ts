// The hours of a day, as a calendar's week has them: which rows stand there, how those at
// the same time stand side by side, and what a row holds that goes to another time.

import {
  dateOf,
  spanOf,
  type DateSpan,
  type Day,
  type Property,
  type RowValues,
} from "@loom/contract";
import { dayFrom } from "@loom/formula";
import { anHourLong, movedTo, startingAt } from "./dates.ts";
import { addDays } from "./days.ts";
import type { Span } from "./timelines.ts";

const aDay = 24 * 60;
/** What is dragged or moved by a key goes this many minutes at a time. */
export const minutesAtOnce = 15;
/** What is shorter is drawn this long, as is what has no end. */
const shortest = 30;
/** Those that show where no row is at another one. */
const usual = { from: 8, to: 20 };

const two = (part: number) => String(part).padStart(2, "0");
const clockAt = (minutes: number) => `${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** When something begins and ends, in minutes from the start of its first day. */
interface Minutes {
  begins: number;
  ends: number | null;
}
function minutesIn({ from, at, to, until }: DateSpan): Minutes | null {
  if (at === undefined) return null;
  const later = (dayFrom(to)! - dayFrom(from)!) * aDay;
  return { begins: minutesOf(at), ends: until === undefined ? null : later + minutesOf(until) };
}

/** Whether a Date stands at its hours: it has a time, and is over in less than a day. */
export function hasHours(value: unknown): boolean {
  const span = spanOf(value);
  const minutes = span && minutesIn(span);
  return minutes !== null && (minutes.ends ?? minutes.begins) - minutes.begins < aDay;
}

/** What of a Date is on one day, in minutes from the start of that day. */
export interface HoursOfDay {
  day: Day;
  from: number;
  to: number;
  /** It began the day before, or ends the day after. */
  isFromBefore: boolean;
  goesOn: boolean;
}

/** Where a Date stands on its day, and on the next one where it goes on over midnight. */
export function hoursOf(value: unknown): HoursOfDay[] {
  const span = spanOf(value);
  if (!span || !hasHours(value)) return [];
  const { begins, ends } = minutesIn(span)!;
  const end = Math.max(ends ?? 0, begins + shortest);
  // What begins right before midnight and has no end stays on its day.
  if ((ends ?? begins) <= aDay) {
    const to = Math.min(aDay, end);
    return [
      {
        day: span.from,
        from: Math.min(begins, aDay - shortest),
        to,
        isFromBefore: false,
        goesOn: false,
      },
    ];
  }
  return [
    { day: span.from, from: begins, to: aDay, isFromBefore: false, goesOn: true },
    {
      day: addDays(span.from, 1),
      from: 0,
      to: Math.max(shortest, end - aDay),
      isFromBefore: true,
      goesOn: false,
    },
  ];
}

/** A row at its hours, beside those that are at the same time. */
export interface HourBlock<Row> extends HoursOfDay {
  row: Row;
  /** The first one is 0. */
  column: number;
  /** How many share the width. */
  columns: number;
}

/** The rows of each day that stand at their hours, from morning to evening. */
export function blocksIn<Row extends { id: string }>(
  rows: readonly Row[],
  {
    on,
    valuesOf,
    stretch,
  }: { on: Pick<Property, "id">; valuesOf: (rowId: string) => RowValues; stretch: Span },
): ReadonlyMap<Day, HourBlock<Row>[]> {
  const all = rows
    .flatMap((row) => hoursOf(valuesOf(row.id)[on.id]).map((hours) => ({ row, ...hours })))
    .filter(({ day }) => day >= stretch.from && day <= stretch.to)
    // Of those that begin together the longest is first.
    .toSorted((a, b) => a.from - b.from || b.to - a.to);
  const days = new Map<Day, HourBlock<Row>[]>();
  for (const [day, there] of Map.groupBy(all, (each) => each.day)) {
    days.set(day, sideBySide(there));
  }
  return days;
}

/** Those that overlap, straight or by way of another one, have columns of the same width. */
function sideBySide<Row>(hours: readonly (HoursOfDay & { row: Row })[]): HourBlock<Row>[] {
  const blocks: HourBlock<Row>[] = [];
  let together: HourBlock<Row>[] = [];
  /** Until when each column is taken. */
  let taken: number[] = [];
  const over = () => {
    for (const each of together) each.columns = taken.length;
    blocks.push(...together);
    [together, taken] = [[], []];
  };
  for (const each of hours) {
    if (together.length > 0 && each.from >= Math.max(...taken)) over();
    const free = taken.findIndex((until) => until <= each.from);
    const column = free === -1 ? taken.length : free;
    taken[column] = each.to;
    together.push({ ...each, column, columns: 1 });
  }
  over();
  return blocks;
}

/** From which hour to which a week shows: those of a working day, and as far as its rows go. */
export function hoursShown(blocks: Iterable<Pick<HoursOfDay, "from" | "to">>): {
  from: number;
  to: number;
} {
  let { from, to } = usual;
  for (const block of blocks) {
    from = Math.min(from, Math.floor(block.from / 60));
    to = Math.max(to, Math.ceil(block.to / 60));
  }
  return { from, to };
}

/** The nearest minute that something can be dragged to. */
export const nearestStep = (minutes: number): number =>
  Math.round(minutes / minutesAtOnce) * minutesAtOnce;

/** That many minutes from the start of a day on, which may be on another one. */
function momentAt(day: Day, minutes: number): { day: Day; time: string } {
  const days = Math.floor(minutes / aDay);
  return { day: addDays(day, days), time: clockAt(minutes - days * aDay) };
}

/** An hour from this minute of a day on: what a new row there holds. */
export const anHourAt = (day: Day, minutes: number): string => {
  const { day: from, time } = momentAt(day, minutes);
  return anHourLong(dateOf({ from, at: time, to: from }));
};

/**
 * The same from this minute of a day on, as long as it is. What was about a whole day takes
 * an hour, and what goes over several keeps its times and goes to that day.
 */
export function atMinute(value: string | null, day: Day, minutes: number): string {
  const span = spanOf(value);
  if (!span) return anHourAt(day, minutes);
  if (!hasHours(value)) {
    if (span.to !== span.from) return movedTo(value!, day);
    return anHourLong(startingAt(movedTo(value!, day), clockAt(minutes)));
  }
  const { day: from, time } = momentAt(day, minutes);
  return startingAt(movedTo(value!, from), time);
}

/** The same until this minute of a day: a step long at least, and less than a day. */
export function endingAtMinute(value: string, day: Day, minutes: number): string {
  const span = spanOf(value);
  const own = span && minutesIn(span);
  if (!own) return value;
  const asked = (dayFrom(day)! - dayFrom(span.from)!) * aDay + minutes;
  const ends = Math.min(
    own.begins + aDay - minutesAtOnce,
    Math.max(own.begins + minutesAtOnce, asked),
  );
  const { day: to, time } = momentAt(span.from, ends);
  return dateOf({ ...span, to, until: time });
}

/** The same so many minutes later, or earlier, or its end alone. */
export function laterByMinutes(value: string, minutes: number, part: "all" | "end"): string {
  const span = spanOf(value);
  const own = span && minutesIn(span);
  if (!own) return value;
  return part === "all"
    ? atMinute(value, span.from, own.begins + minutes)
    : endingAtMinute(value, span.from, (own.ends ?? own.begins) + minutes);
}

/** The same for the whole of its day. */
export const withoutHours = (value: string, day: Day): string => {
  const whole = startingAt(movedTo(value, day), null);
  // What ends after midnight is over with its day.
  const { to: _, ...span } = spanOf(whole)!;
  return dateOf({ ...span, to: day });
};
