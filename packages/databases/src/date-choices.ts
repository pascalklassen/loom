// The Dates that a Page's text offers for the words after "@": "today", "fri", "5 Jan 14:30",
// "remind me tomorrow at 9:00".

import { dateOf, fold, spanOf, type Day } from "@loom/contract";
import { t } from "@loom/language";
import { dateInWords, readDate, remindedOf } from "./dates.ts";
import { addDays, dayInWords } from "./days.ts";

export interface DateChoice {
  value: string;
  /** "Friday", "Remind me: Tomorrow, 09:00" */
  name: string;
  /** The words say this day and nothing else, so it comes before whatever else they find. */
  isSaid: boolean;
}

const mostNamed = 3;
/** Of any language that Loom speaks, as the words of a day are. */
const reminding = /^(remind(?:er)?|erinner(?:e|ung)?)(?: (?:me|mich|to|on|an|am))*(?: |$)/;
/** What a time at the end begins with, while the rest of it is still to be typed. */
const unfinished =
  /(?:[\s,]+(?:at|um|to|bis|[-–—]))?[\s,]+(?:at?|um?|to?|b(?:is?)?|[-–—]|\d[\d:.]*)$/;
const morning = "09:00";

/** What these words offer, the best first. */
export function datesFor(words: string, today: Day): DateChoice[] {
  const text = words.trim().toLowerCase().replaceAll(/\s+/g, " ");
  if (text === "") {
    return [chosen(today, today, false), reminded(addDays(today, 1), today, false)];
  }
  const asks = reminding.exec(text);
  if (asks) {
    const rest = text.slice(asks[0].length);
    const days = rest === "" ? [1, 7].map((later) => addDays(today, later)) : daysFor(rest, today);
    return days.map((value) => reminded(value, today, true));
  }
  // "mon" may be the beginning of anything.
  const isWhole = readDate(text, today) !== null && (text.length > 3 || /\d/.test(text));
  const choices = daysFor(text, today).map((value) => chosen(value, today, isWhole));
  // "rem" is on its way there.
  const isOnTheWay = text.length > 1 && ["remind", "erinner"].some((each) => each.startsWith(text));
  return isOnTheWay ? [...choices, reminded(addDays(today, 1), today, false)] : choices;
}

/** The Date that is said, or the days whose name begins so. */
function daysFor(text: string, today: Day): string[] {
  const read = readDate(text, today) ?? readDate(text.replace(unfinished, ""), today);
  if (read !== null) return [read];
  return Array.from({ length: 8 }, (_, days) => addDays(today, days - 1))
    .filter((day) => fold(dayInWords(day, today)).startsWith(fold(text)))
    .toSorted((a, b) => Number(a < today) - Number(b < today))
    .slice(0, mostNamed);
}

const chosen = (value: string, today: Day, isSaid: boolean): DateChoice => ({
  value,
  name: dateInWords(value, today),
  isSaid,
});

/** At its time, or in the morning of a whole day. */
function reminded(value: string, today: Day, isSaid: boolean): DateChoice {
  const span = spanOf(value)!;
  const says =
    span.at === undefined ? dateOf({ from: span.from, to: span.from, at: morning }) : value;
  const remind = span.at === undefined ? { before: 0, at: morning } : { minutes: 0 };
  return {
    value: remindedOf(value, remind),
    name: t("databases.reminders.meAt", { when: dateInWords(says, today) }),
    isSaid,
  };
}
