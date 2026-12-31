// How a reminder is said: "the day before at 18:00", "30 minutes before".

import type { Reminder } from "@loom/contract";
import { listed, t } from "@loom/language";
import { clockInWords } from "./dates.ts";

/** As they come, the earliest first; those that count back from a time after the others. */
const asTheyCome = (reminders: readonly Reminder[]): Reminder[] =>
  reminders.toSorted((a, b) => {
    if ("minutes" in a || "minutes" in b) {
      return ("minutes" in b ? b.minutes : Infinity) - ("minutes" in a ? a.minutes : Infinity);
    }
    return b.before - a.before || (a.at < b.at ? -1 : 1);
  });

/** "on the day", "the day before", "3 days before", "a week before". */
function beforeWithin(before: number): string {
  if (before === 0) return t("databases.reminders.onDay");
  if (before === 1) return t("databases.reminders.dayBefore");
  if (before === 7) return t("databases.reminders.weekBefore");
  return before % 7 === 0
    ? t("databases.reminders.weeksBefore", { many: before / 7 })
    : t("databases.reminders.daysBefore", { many: before });
}

const byItself = (words: string) => `${words[0]!.toUpperCase()}${words.slice(1)}`;
/** The same by itself: "On the day". */
export const beforeInWords = (before: number): string => byItself(beforeWithin(before));

/** "at its time", "10 minutes before", "an hour before", "2 hours before". */
function minutesWithin(minutes: number): string {
  if (minutes === 0) return t("databases.reminders.atItsTime");
  if (minutes === 60) return t("databases.reminders.hourBefore");
  return minutes % 60 === 0
    ? t("databases.reminders.hoursBefore", { many: minutes / 60 })
    : t("databases.reminders.minutesBefore", { count: minutes });
}
/** The same by itself: "At its time". */
export const minutesInWords = (minutes: number): string => byItself(minutesWithin(minutes));

/** "a week before at 09:00 and on the day at 09:00" */
export const remindersInWords = (reminders: readonly Reminder[]): string =>
  listed(
    asTheyCome(reminders).map((each) =>
      "minutes" in each
        ? minutesWithin(each.minutes)
        : t("databases.reminders.at", {
            when: beforeWithin(each.before),
            time: clockInWords(each.at),
          }),
    ),
  );
