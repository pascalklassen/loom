// A day and a time of day in words, as the person has dates written.

import { dateFormat, t } from "@loom/language";

const dayFormat = dateFormat({ weekday: "short", day: "numeric", month: "short" });
const yearFormat = dateFormat({ day: "numeric", month: "short", year: "numeric" });

/** Within a sentence: "today", "yesterday", "Tue, 1 Dec", with the year in another one. */
export function dayInWords(at: number, now: number): string {
  const date = new Date(at);
  const today = new Date(now);
  const isDaysBack = (days: number) =>
    date.toDateString() ===
    new Date(today.getFullYear(), today.getMonth(), today.getDate() - days).toDateString();
  if (isDaysBack(0)) return t("days.todayWithin");
  if (isDaysBack(1)) return t("days.yesterdayWithin");
  return (date.getFullYear() === today.getFullYear() ? dayFormat : yearFormat)(date);
}

/** "08:15" */
export const timeInWords = dateFormat({ timeStyle: "short" });
