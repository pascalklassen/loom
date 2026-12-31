// What a row holds for a Date, as one text: a day, a day with a time, or from one to another,
// with a reminder of its own after it (docs/adr/0018). Whoever reads one asks `spanOf`, and
// never looks into the text.
//
//   2026-12-28                             a whole day
//   2026-12-28T14:30                       at a time, by the clock where Loom runs
//   2026-12-28/2026-12-30                  through a last day
//   2026-12-28T14:30/2026-12-28T15:30      until a time
//   2026-12-28T14:30 -30m                  and remind 30 minutes before
//   2026-12-28 -1dT18:00                   and remind at 18:00 the day before

import { z } from "zod";

/** A time by the clock, as "09:00". */
export const clockTime = z
  .string()
  .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, { error: "A time is like 09:00" });

/** How many days before one a reminder can be. */
export const longestBefore = 365;
/** The same in minutes, before a time. */
export const mostMinutesBefore = longestBefore * 24 * 60;

/** So many days before the day, at a time; or so many minutes before the Date's own time. */
export type OwnReminder = { before: number; at: string } | { minutes: number };

/** What a Date's value says, part by part. */
export interface DateSpan {
  /** The first day. */
  from: string;
  /** The time it begins; without one it is about whole days. */
  at?: string;
  /** The last day, which is the first one where it has no other. */
  to: string;
  /** The time it ends, and only with one it begins at. */
  until?: string;
  remind?: OwnReminder;
}

const time = "(?:[01]\\d|2[0-3]):[0-5]\\d";
const date = "\\d{4}-\\d{2}-\\d{2}";
const form = new RegExp(
  `^(${date})(?:T(${time}))?(?:/(${date})(?:T(${time}))?)?(?: -(?:(\\d{1,6})m|(\\d{1,3})dT(${time})))?$`,
);
const isDay = (text: string) => !text.startsWith("0000") && z.iso.date().safeParse(text).success;

/** What a Date holds, as a row has it. */
export const dateValue = z.string().refine((text) => spanOf(text) !== null);

/** The parts of a value; null for what is none, such as an end before its beginning. */
export function spanOf(value: unknown): DateSpan | null {
  if (typeof value !== "string") return null;
  // Nearly every one is a day alone.
  if (value.length === 10) return isDay(value) ? { from: value, to: value } : null;
  const [, from, at, to = from, until, minutes, before, remindAt] = form.exec(value) ?? [];
  if (from === undefined || to === undefined || !isDay(from) || !isDay(to)) return null;
  const isSpan = value.includes("/");
  if (isSpan && (at === undefined) !== (until === undefined)) return null;
  if (`${to}${until ?? ""}` < `${from}${(isSpan && at) || ""}`) return null;
  const span: DateSpan = { from, to };
  if (at !== undefined) span.at = at;
  if (until !== undefined && !(to === from && until === at)) span.until = until;
  if (minutes !== undefined) {
    if (at === undefined || Number(minutes) > mostMinutesBefore) return null;
    span.remind = { minutes: Number(minutes) };
  }
  if (before !== undefined) {
    if (Number(before) > longestBefore) return null;
    span.remind = { before: Number(before), at: remindAt! };
  }
  return span;
}

/** The value that says this, each written in one way alone. */
export function dateOf({ from, at, to, until, remind }: DateSpan): string {
  const begins = at === undefined ? from : `${from}T${at}`;
  const ends = until === undefined ? to : `${to}T${until}`;
  const hasEnd = at === undefined ? to !== from : until !== undefined;
  const reminds =
    remind === undefined
      ? ""
      : "minutes" in remind
        ? ` -${remind.minutes}m`
        : ` -${remind.before}dT${remind.at}`;
  return `${begins}${hasEnd ? `/${ends}` : ""}${reminds}`;
}

/** The first day of a value; null for what is none. */
export const firstDay = (value: unknown): string | null => spanOf(value)?.from ?? null;
/** The last one, which is the same where it has no end. */
export const lastDay = (value: unknown): string | null => spanOf(value)?.to ?? null;

/** A Date in a Page's text as an agent reads and writes it, where a link has its address. */
export const dateAddressOf = (value: string): string => `/dates/${value.replace(" -", "?remind=")}`;
/** The value that such an address says; null for any other. */
export function dateAt(address: string): string | null {
  const [, said, remind] = /^\/dates\/([^?#\s]+)(?:\?remind=([^&#\s]+))?$/.exec(address) ?? [];
  const span = spanOf(remind === undefined ? said : `${said} -${remind}`);
  return span && dateOf(span);
}
