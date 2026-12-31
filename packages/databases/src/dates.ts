// What a Date holds, as people write and read it: a day, one with a time, or from one to
// another. The value itself is read and written by `spanOf` and `dateOf` of `@loom/contract`.

import {
  dateOf,
  firstDay,
  spanOf,
  type DateSpan,
  type Day,
  type OwnReminder,
} from "@loom/contract";
import { dayAsText, dayFrom } from "@loom/formula";
import { dateFormat, t } from "@loom/language";
import { addDays, dayInWords, readDay } from "./days.ts";

const two = (part: number) => String(part).padStart(2, "0");

const inUtc = dateFormat({ timeStyle: "short", timeZone: "UTC" });
/** "14:30", or "2:30 PM" where the person has dates written as in the US. */
export const clockInWords = (time: string): string =>
  inUtc(new Date(`1970-01-01T${time}:00Z`)).replaceAll(/\s/g, " ");

/**
 * A Date as it is shown: "Tomorrow", "Tomorrow, 14:30", "Tomorrow, 14:30–15:30",
 * "Friday to 3 Jan". Without `today` each day is the whole of it, as `dayInWords` has it.
 */
export function dateInWords(value: string, today?: Day): string {
  const span = spanOf(value);
  if (!span) return value;
  const { from, at, to, until } = span;
  const moment = (day: Day, time: string | undefined) => {
    const words = dayInWords(day, today);
    return time === undefined ? words : t("days.at", { day: words, time: clockInWords(time) });
  };
  if (to !== from) return t("days.fromTo", { from: moment(from, at), to: moment(to, until) });
  if (at === undefined || until === undefined) return moment(from, at);
  const times = t("days.times", { from: clockInWords(at), to: clockInWords(until) });
  return t("days.at", { day: dayInWords(from, today), time: times });
}

/**
 * What a Date says beside its first day, for where that is seen: "14:30", "14:30–15:30",
 * "to Friday"; "" for a whole day.
 */
export function restInWords(value: string, today?: Day): string {
  const span = spanOf(value);
  if (!span) return "";
  const { from, at: begins, to, until } = span;
  const clock = begins === undefined ? "" : clockInWords(begins);
  if (to === from) {
    return until === undefined ? clock : t("days.times", { from: clock, to: clockInWords(until) });
  }
  const last = dateInWords(endOf(value), today);
  return clock ? t("days.fromTo", { from: clock, to: last }) : t("days.to", { day: last });
}

/** The same time by the clock on whichever day, with its length and its reminder. */
export function movedTo(value: string, day: Day): string {
  const span = spanOf(value);
  if (!span) return day;
  const length = dayFrom(span.to)! - dayFrom(span.from)!;
  return dateOf({ ...span, from: day, to: addDays(day, length) });
}

/** The same with another last day. One before its first day makes it end on that. */
export function endingOn(value: string, day: Day): string {
  const span = spanOf(value);
  if (!span) return value;
  const to = day < span.from ? span.from : day;
  // One without an end gets one at the time that it begins, until someone says another.
  const until = span.until ?? span.at;
  const ends = to === span.from && until !== undefined && until <= span.at! ? undefined : until;
  const { until: _, ...rest } = span;
  return dateOf({ ...rest, to, ...(ends === undefined ? {} : { until: ends }) });
}

/** The same through this day too: one before its first day begins it instead. */
export const reachingTo = (value: string, day: Day): string => {
  const from = firstDay(value);
  return from === null || day >= from ? endingOn(value, day) : endingOn(movedTo(value, day), from);
};

const minutesAt = (day: Day, time: string) =>
  dayFrom(day)! * 24 * 60 + Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const momentOf = (minutes: number): { day: Day; time: string } => {
  const inDay = ((minutes % 1440) + 1440) % 1440;
  return {
    day: dayAsText((minutes - inDay) / 1440),
    time: `${two(Math.floor(inDay / 60))}:${two(inDay % 60)}`,
  };
};

/** So many minutes after a time on a day, or before it: "2026-12-28T14:00". */
export function minutesLater(day: Day, time: string, minutes: number): string {
  const then = momentOf(minutesAt(day, time) + minutes);
  return `${then.day}T${then.time}`;
}

/**
 * The same from this time on, or as whole days with null. What takes less than a day stays as
 * long as it is; what ends on a later day still ends then.
 */
export function startingAt(value: string, time: string | null): string {
  const span = spanOf(value);
  if (!span) return value;
  const { from, to, until, remind } = span;
  if (time === null) {
    return dateOf({ from, to, ...(remind && !("minutes" in remind) ? { remind } : {}) });
  }
  const starts = { ...span, at: time };
  if (span.at === undefined) return dateOf(to === from ? starts : { ...starts, until: time });
  if (until === undefined) return dateOf(starts);
  const long = minutesAt(to, until) - minutesAt(from, span.at);
  if (long >= 1440) return dateOf(starts);
  const ends = momentOf(minutesAt(from, time) + long);
  return dateOf({ ...starts, to: ends.day, until: ends.time });
}

/** The same until this time, on the next day where that is earlier than it begins; null for no end. */
export function endingAt(value: string, time: string | null): string {
  const span = spanOf(value);
  if (!span) return value;
  const { until: _, ...rest } = span;
  if (time === null) return dateOf({ ...rest, to: span.from });
  if (span.at === undefined) return value;
  const isNextDay = span.to === span.from && time < span.at;
  return dateOf({ ...rest, to: isNextDay ? addDays(span.to, 1) : span.to, until: time });
}

/** The same with an hour of it, for one that has a time and no end. */
export function anHourLong(value: string): string {
  const span = spanOf(value);
  if (span?.at === undefined) return value;
  const ends = momentOf(minutesAt(span.from, span.at) + 60);
  return dateOf({ ...span, to: ends.day, until: ends.time });
}

/** When it begins, by itself: what the earliest of many is told by. */
export const beginOf = (value: string): string => {
  const { from, at } = spanOf(value) ?? { from: value };
  return dateOf({ from, to: from, ...(at === undefined ? {} : { at }) });
};
/** When it ends, by itself, which is when it begins where it has no end. */
export const endOf = (value: string): string => {
  const { from, at, to, until } = spanOf(value) ?? { from: value, to: value };
  const time = until ?? (to === from ? at : undefined);
  return dateOf({ from: to, to, ...(time === undefined ? {} : { at: time }) });
};
/** Without its reminder: what it is sorted by. */
export const withoutReminder = (value: string): string => {
  const { remind, ...span } = spanOf(value) ?? {};
  return remind === undefined ? value : dateOf(span as DateSpan);
};
/** With the reminder that a row has there, unless it has one itself or it can't go with it. */
export function keepingReminder(value: string, held: unknown): string {
  const span = spanOf(value);
  const remind = spanOf(held)?.remind;
  if (!span || span.remind || !remind) return value;
  const reminding = dateOf({ ...span, remind });
  // Minutes before a time need one.
  return spanOf(reminding) ? reminding : value;
}

/** The same with this reminder of its own, or with null without one. */
export function remindedOf(value: string, remind: OwnReminder | null): string {
  const span = spanOf(value);
  if (!span) return value;
  const { remind: _, ...rest } = span;
  // Nothing can be counted back from no time.
  const fits = remind && (span.at !== undefined || !("minutes" in remind));
  return dateOf({ ...rest, ...(fits ? { remind } : {}) });
}

/** What is given in place of a value, with that one's reminder where it says none itself. */
export function keepingReminder(given: string, before: unknown): string {
  const own = spanOf(before)?.remind;
  return own && !spanOf(given)?.remind ? remindedOf(given, own) : given;
}

/** Whether any of its days is one of these, the first and the last one included. */
export const isWithin = ({ from, to }: DateSpan, first?: Day, last?: Day): boolean =>
  (first === undefined || to >= first) && (last === undefined || from <= last);

/** A time at the end of what is typed: 14:30, 14.30 Uhr, 14 Uhr, 2pm, 2:30 PM, T14:30. */
const clocks = [
  /(?:^|[\s,t])(?:at |um |ab )?(?<hour>\d{1,2}):(?<minute>\d{2})(?:\s*(?<half>[ap])\.?m\.?|\s*(?:uhr|h))?$/,
  /(?:^|[\s,])(?:at |um |ab )?(?<hour>\d{1,2})(?:\.(?<minute>\d{2}))?\s*(?:(?<half>[ap])\.?m\.?|uhr)$/,
];

/** What is typed without the time at its end, and that time; null for one that no clock shows. */
function clockIn(text: string): { rest: string; time?: string } | null {
  const found = clocks.map((form) => form.exec(text)).find((each) => each);
  if (!found) return { rest: text };
  const { hour, minute = "0", half } = found.groups!;
  let [hours, minutes] = [Number(hour), Number(minute)];
  if (half !== undefined) {
    if (hours < 1 || hours > 12) return null;
    hours = (hours % 12) + (half === "p" ? 12 : 0);
  }
  if (hours > 23 || minutes > 59) return null;
  const rest = text.slice(0, found.index).replace(/[\s,]+$/, "");
  return { rest, time: `${two(hours)}:${two(minutes)}` };
}

/** A time typed by itself, as "14:30": 14:30, 14.30, 1430, 14, 9 Uhr, 2pm; null for none. */
export function readClock(words: string): string | null {
  const text = words.trim().toLowerCase();
  const bare = /^(\d{1,2})[:.]?(\d{2})?$/.exec(text);
  const found = clockIn(bare ? `${bare[1]}:${bare[2] ?? "00"}` : text);
  return found?.rest === "" && found.time !== undefined ? found.time : null;
}

/** What stands between the two ends: "to", "bis", a dash. One without spaces only beside a time or a point. */
const between =
  /\s+(?:to|until|till|bis)\s+|\s+[-–—]\s+|\s*[–—]\s*|(?<=:\d\d|\d\.|uhr|[ap]m|[ap]\.m\.|(?:^|\s)\d{1,2})-(?=\d{1,2}(?:[:.]\d|\s*(?:uhr|[ap]\.?m)))/;

/**
 * The value that words say, or null where they say none: "tomorrow 14:30", "5 Jan to 8 Jan",
 * "morgen 14–15 Uhr", or as it is kept. A time alone is today's; what ends at an earlier time
 * than it begins ends the day after.
 */
export function readDate(words: string, today: Day): string | null {
  const kept = spanOf(words.trim());
  if (kept) return dateOf(kept);
  const text = words
    .trim()
    .toLowerCase()
    .replaceAll(/\s+/g, " ")
    .replace(/^(?:from|von|vom) /, "");
  const alone = momentIn(text, today);
  if (alone) return dateOf({ ...alone, to: alone.from });
  const cut = between.exec(text);
  if (!cut) return null;
  const [left, right] = [text.slice(0, cut.index), text.slice(cut.index + cut[0].length)];
  // Of "14–15 Uhr" the first says less than it means.
  const unit = /uhr$|[ap]\.?m\.?$/.exec(right)?.[0];
  const begins =
    momentIn(left, today) ??
    (unit !== undefined && /(?:^|\s)\d{1,2}(?:[.:]\d{2})?$/.test(left)
      ? momentIn(`${left} ${unit}`, today)
      : null);
  if (!begins) return null;
  const { from, at } = begins;
  const ends = momentIn(right, from);
  if (!ends || (at === undefined) !== (ends.at === undefined)) return null;
  const isTimeAlone = clockIn(right)?.rest === "";
  if (at === undefined || !isTimeAlone) return written({ ...begins, to: ends.from }, ends.at);
  if (ends.at! >= at) return written({ ...begins, to: from }, ends.at);
  // "11–1 pm" could be either.
  return unit?.startsWith("p") || unit?.startsWith("a")
    ? null
    : written({ ...begins, to: addDays(from, 1) }, ends.at);
}

/** Written in the one way; null where it ends before it begins. */
const written = (span: DateSpan, until: string | undefined): string | null => {
  const kept = spanOf(dateOf({ ...span, ...(until === undefined ? {} : { until }) }));
  return kept && dateOf(kept);
};

/** One end of it: a day, a day with a time, or a time alone on the day it is seen from. */
function momentIn(text: string, seen: Day): Pick<DateSpan, "from" | "at"> | null {
  const day = readDay(text, seen);
  if (day !== null) return { from: day };
  const found = clockIn(text);
  if (!found || found.time === undefined) return null;
  const from = found.rest === "" ? seen : readDay(found.rest, seen);
  return from === null ? null : { from, at: found.time };
}
