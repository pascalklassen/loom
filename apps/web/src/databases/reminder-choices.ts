// What a reminder's menu offers, for a Date's Property and for one Date of its own: so many
// days before, or so many minutes before its time.

import type { Reminder } from "@loom/contract";
import { beforeInWords, minutesInWords, usualMinutes } from "@loom/databases";

const usualDays = [0, 1, 2, 3, 7, 14, 30];

/** One of the choices: "2d" for two days, "30m" for half an hour. */
export const idOfWhen = (reminder: Reminder): string =>
  "minutes" in reminder ? `${reminder.minutes}m` : `${reminder.before}d`;

/** What is picked says when; its time of day stays, and is nine where it had none. */
export const whenFrom = (id: string, now: Reminder): Reminder =>
  id.endsWith("m")
    ? { minutes: Number.parseInt(id, 10) }
    : { before: Number.parseInt(id, 10), at: "at" in now ? now.at : "09:00" };

const withNow = (usual: readonly number[], now: number | undefined) =>
  [...new Set(now === undefined ? usual : [...usual, now])].toSorted((a, b) => a - b);

/** The usual ones, and what it is now. */
export const daysChoice = (now: Reminder) =>
  withNow(usualDays, "minutes" in now ? undefined : now.before).map((days) => ({
    id: `${days}d`,
    name: beforeInWords(days),
  }));
export const minutesChoice = (now: Reminder) =>
  withNow(usualMinutes, "minutes" in now ? now.minutes : undefined).map((minutes) => ({
    id: `${minutes}m`,
    name: minutesInWords(minutes),
  }));
