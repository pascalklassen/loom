// The days of a month as a calendar shows them, a week from Monday or Sunday on as the person
// has dates written, and where the keys lead among them: for the date picker (components/calendar.tsx) and for a View of a Database that is a
// calendar (apps/web/src/databases/view-calendar.tsx). A day is its date, "2026-12-28".

import { dateFormat, weekStart } from "@loom/language";

const inUtc = (options: Intl.DateTimeFormatOptions) => dateFormat({ ...options, timeZone: "UTC" });
const weekdayFormat = inUtc({ weekday: "long" });
const shortWeekdayFormat = inUtc({ weekday: "short" });

const dateOf = (day: string) => new Date(`${day}T00:00:00Z`);
const dayOf = (date: Date) => date.toISOString().slice(0, 10);
/** The day so many days on, or back. */
export const daysOn = (day: string, by: number) => {
  const date = dateOf(day);
  date.setUTCDate(date.getUTCDate() + by);
  return dayOf(date);
};
/** The same day of another month, or that month's last where it has no such day. */
export const monthsOn = (day: string, by: number) => {
  const first = dateOf(`${day.slice(0, 7)}-01`);
  first.setUTCMonth(first.getUTCMonth() + by + 1, 0);
  const last = first.getUTCDate();
  first.setUTCDate(Math.min(Number(day.slice(8)), last));
  return dayOf(first);
};
/** How many days into its week. */
const intoWeek = (day: string) => (dateOf(day).getUTCDay() + 7 - weekStart()) % 7;

/** What the days of a week are called, the first one first; `short` as over a month: "Mon". */
export const weekdays = (form: "long" | "short" = "long"): string[] => {
  const says = form === "long" ? weekdayFormat : shortWeekdayFormat;
  // A Monday.
  const first = daysOn("2027-01-04", weekStart() - 1);
  return [0, 1, 2, 3, 4, 5, 6].map((at) => says(dateOf(daysOn(first, at))));
};

const monthFormat = inUtc({ month: "long", year: "numeric" });
/** The month a day is in: "December 2026" */
export const monthName = (day: string) => monthFormat(dateOf(day));
const fullFormat = inUtc({ weekday: "long", day: "numeric", month: "long", year: "numeric" });
/** "Monday, 28 December 2026" */
export const inFull = (day: string) => fullFormat(dateOf(day));

/** The whole weeks that hold a day's month. */
export function weeksOf(day: string): string[][] {
  const month = day.slice(0, 7);
  const first = `${month}-01`;
  const start = daysOn(first, -intoWeek(first));
  return [0, 1, 2, 3, 4, 5]
    .map((week) => [0, 1, 2, 3, 4, 5, 6].map((index) => daysOn(start, week * 7 + index)))
    .filter((week) => week.some((each) => each.startsWith(month)));
}

/** The week a day is in. */
export const weekOf = (day: string): string[] => {
  const first = daysOn(day, -intoWeek(day));
  return [0, 1, 2, 3, 4, 5, 6].map((index) => daysOn(first, index));
};

/** Where a key leads from a day; undefined for any other key. */
export function ledBy(key: string, at: string): string | undefined {
  switch (key) {
    case "ArrowLeft":
      return daysOn(at, -1);
    case "ArrowRight":
      return daysOn(at, 1);
    case "ArrowUp":
      return daysOn(at, -7);
    case "ArrowDown":
      return daysOn(at, 7);
    case "Home":
      return daysOn(at, -intoWeek(at));
    case "End":
      return daysOn(at, 6 - intoWeek(at));
    case "PageUp":
      return monthsOn(at, -1);
    case "PageDown":
      return monthsOn(at, 1);
  }
  return undefined;
}
