// Days as people write and read them. A day is a text such as "2026-12-28";
// today is always the caller's to say.

import type { Day } from "@loom/contract";
import { dayAsText, dayFrom, dayOf } from "@loom/formula";
import { dateFormat, isMonthFirst, t } from "@loom/language";

/** The day so many days later, or earlier. */
export function addDays(day: Day, days: number): Day {
  return dayAsText(dayFrom(day)! + days);
}

/**
 * A day as it is shown: "Today", "Tomorrow", "Yesterday", "Friday" for one in the
 * next six days, "5 Jan", or "5 Jan 2027" in another year; "Jan 5, 2027" where the person has
 * dates written as in the US. Without `today` it is always the whole of it, for what is read
 * on some other day.
 */
export function dayInWords(day: Day, today?: Day): string {
  const at = dayFrom(day);
  if (at === null) return day;
  if (today === undefined) return withYear(at);
  const now = dayFrom(today)!;
  if (at === now) return t("days.today");
  if (at === now + 1) return t("days.tomorrow");
  if (at === now - 1) return t("days.yesterday");
  if (at > now && at < now + 7) return weekday(at);
  return dayOf(at).year === dayOf(now).year ? withoutYear(at) : withYear(at);
}

/** Counted days as `Intl` takes them, whatever the time zone. */
const inUtc = (options: Intl.DateTimeFormatOptions) => {
  const write = dateFormat({ ...options, timeZone: "UTC" });
  return (at: number) => write(at * 86_400_000);
};
const weekday = inUtc({ weekday: "long" });
/** "Monday" first, or "Montag": 1970 began on a Thursday. */
export const weekdayNames = (): string[] =>
  Array.from({ length: 7 }, (_, index) => weekday(index + 4));
/** "Monday" for a day that is one. */
export const weekdayOf = (day: Day): string => by(weekday)(day);
const withYear = inUtc({ day: "numeric", month: "short", year: "numeric" });
const withoutYear = inUtc({ day: "numeric", month: "short" });
const inFull = inUtc({ weekday: "long", day: "numeric", month: "long", year: "numeric" });
const monthAlone = inUtc({ month: "short" });
const monthAndYear = inUtc({ month: "short", year: "numeric" });
const longMonthAndYear = inUtc({ month: "long", year: "numeric" });

const by = (write: (at: number) => string) => (day: Day) => {
  const at = dayFrom(day);
  return at === null ? day : write(at);
};
/** "5 Jan", whichever year it is in. */
export const dayWithoutYear = by(withoutYear);
/** "Jan" */
export const shortMonth = by(monthAlone);
/** "Jan 2027" */
export const shortMonthAndYear = by(monthAndYear);
/** "January 2027" */
export const monthInWords = by(longMonthAndYear);

/** The whole of it with its weekday, as the name of what is for that day: "Monday, 28 December 2026". */
export const longDay = by(inFull);

const written = [
  /** 2027-01-05 */
  /^(?<year>\d{4})-(?<month>\d{1,2})-(?<day>\d{1,2})$/,
  /** 5 Jan, 5. January 2027, 5. März */
  /^(?<day>\d{1,2})(?:\.|st|nd|rd|th)?\s*(?<name>[a-zä]{3,9})\.?,?\s*(?<year>\d{4})?$/,
  /** Jan 5, January 5, 2027 */
  /^(?<name>[a-zä]{3,9})\.?\s*(?<day>\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(?<year>\d{4}))?$/,
  /** 5.1.2027: whoever writes points puts the day first */
  /^(?<day>\d{1,2})\.(?<month>\d{1,2})(?:\.(?<year>\d{4})?)?$/,
];
/** 5/1, which is the first of May in the US. */
const slashed = {
  dayFirst: /^(?<day>\d{1,2})\/(?<month>\d{1,2})(?:\/(?<year>\d{4})?)?$/,
  monthFirst: /^(?<month>\d{1,2})\/(?<day>\d{1,2})(?:\/(?<year>\d{4})?)?$/,
};

/** English and German ones are read alike, whichever language is spoken. */
const near = [
  { words: ["yesterday", "gestern"], days: -1 },
  { words: ["today", "heute"], days: 0 },
  { words: ["tomorrow", "morgen"], days: 1 },
];
const monthNames = [
  "january february march april may june july august september october november december",
  "januar februar märz april mai juni juli august september oktober november dezember",
].map((names) => names.split(" "));

const weekdays = [
  "monday tuesday wednesday thursday friday saturday sunday",
  "montag dienstag mittwoch donnerstag freitag samstag sonntag",
  "mon tue wed thu fri sat sun",
].map((names) => names.split(" "));

/** The next such weekday after today, as `dayInWords` says it: today is "today". */
function weekdayAfter(text: string, today: Day): Day | null {
  const names = weekdays.find((each) => each.includes(text));
  if (!names) return null;
  // 1970 began on a Thursday.
  const now = (dayFrom(today)! + 3) % 7;
  return addDays(today, ((names.indexOf(text) - now + 6) % 7) + 1);
}

/**
 * The day that words name, or null when they name none. Without a year it is the
 * next such day, today included; a weekday is one of the next seven days.
 */
export function readDay(words: string, today: Day): Day | null {
  const text = words.trim().toLowerCase().replaceAll(/\s+/g, " ");
  const said = near.find(({ words: names }) => names.includes(text));
  if (said) return addDays(today, said.days);
  const next = weekdayAfter(text, today);
  if (next !== null) return next;
  const forms = [...written, isMonthFirst() ? slashed.monthFirst : slashed.dayFirst];
  const found = forms.map((form) => form.exec(text)?.groups).find((groups) => groups);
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
  1 + Math.max(...monthNames.map((names) => names.findIndex((month) => month.startsWith(name))));
