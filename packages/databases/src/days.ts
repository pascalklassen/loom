// Days as people write and read them. A day is a text such as "2026-12-28";
// today is always the caller's to say.

import type { Day } from "@loom/contract";
import { dayAsText, dayFrom, dayOf } from "@loom/formula";

const months =
  "January February March April May June July August September October November December"
    .split(" ")
    .map((name) => ({ name, short: name.slice(0, 3), start: name.slice(0, 3).toLowerCase() }));
export const weekdayNames = "Monday Tuesday Wednesday Thursday Friday Saturday Sunday".split(" ");

/** The day so many days later, or earlier. */
export function addDays(day: Day, days: number): Day {
  return dayAsText(dayFrom(day)! + days);
}

/**
 * A day as it is shown: "Today", "Tomorrow", "Yesterday", "Friday" for one in the
 * next six days, "5 Jan", or "5 Jan 2027" in another year. Without `today` it is
 * always the whole of it, for what is read on some other day.
 */
export function dayInWords(day: Day, today?: Day): string {
  const at = dayFrom(day);
  if (at === null) return day;
  const { year, month, day: ofMonth } = dayOf(at);
  const short = `${ofMonth} ${months[month - 1]!.short}`;
  if (today === undefined) return `${short} ${year}`;
  const now = dayFrom(today)!;
  if (at === now) return "Today";
  if (at === now + 1) return "Tomorrow";
  if (at === now - 1) return "Yesterday";
  if (at > now && at < now + 7) return weekdayAt(at);
  return year === dayOf(now).year ? short : `${short} ${year}`;
}

/** The whole of it with its weekday, as the name of what is for that day: "Monday, 28 December 2026". */
export function longDay(day: Day): string {
  const at = dayFrom(day);
  if (at === null) return day;
  const { year, month, day: ofMonth } = dayOf(at);
  return `${weekdayAt(at)}, ${ofMonth} ${months[month - 1]!.name} ${year}`;
}

/** "January" for 1. */
export const monthOf = (month: number): string => months[month - 1]!.name;

/** The first of January 1970 was a Thursday. */
const weekdayAt = (at: number): string => weekdayNames[(((at + 3) % 7) + 7) % 7]!;

const written = [
  /** 2027-01-05 */
  /^(?<year>\d{4})-(?<month>\d{1,2})-(?<day>\d{1,2})$/,
  /** 5 Jan, 5. January 2027 */
  /^(?<day>\d{1,2})(?:\.|st|nd|rd|th)?\s*(?<name>[a-z]{3,9})\.?,?\s*(?<year>\d{4})?$/,
  /** Jan 5, January 5, 2027 */
  /^(?<name>[a-z]{3,9})\.?\s*(?<day>\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(?<year>\d{4}))?$/,
  /** 5/1, 5.1.2027: the day comes first */
  /^(?<day>\d{1,2})[./](?<month>\d{1,2})(?:[./](?<year>\d{4})?)?$/,
];

/**
 * The day that words name, or null when they name none. Without a year it is the
 * next such day, today included.
 */
export function readDay(words: string, today: Day): Day | null {
  const text = words.trim().toLowerCase().replaceAll(/\s+/g, " ");
  if (text === "today") return today;
  if (text === "tomorrow") return addDays(today, 1);
  if (text === "yesterday") return addDays(today, -1);
  const found = written.map((form) => form.exec(text)?.groups).find((groups) => groups);
  if (!found) return null;
  const month = found.name === undefined ? Number(found.month) : monthNamed(found.name);
  const dayIn = (year: number) => {
    const iso = [String(year).padStart(4, "0"), two(month), two(Number(found.day))].join("-");
    return dayFrom(iso) === null ? null : iso;
  };
  if (found.year !== undefined) return dayIn(Number(found.year));
  const thisYear = dayOf(dayFrom(today)!).year;
  // The 29th of February may be up to eight years away.
  for (let year = thisYear; year <= thisYear + 8; year += 1) {
    const day = dayIn(year);
    if (day !== null && day >= today) return day;
  }
  return null;
}

const two = (part: number) => String(part).padStart(2, "0");
/** From 1; 0 for a word that is no month. "sept" is one, "junk" isn't. */
const monthNamed = (name: string) =>
  1 + months.findIndex(({ name: month }) => month.toLowerCase().startsWith(name));
