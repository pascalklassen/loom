// A backup in words: when it was made, and how large it is.

import { numberFormat } from "@loom/language";
import { dayInWords, timeInWords } from "../day-words.ts";
import { capitalized } from "../words.ts";

/** Within a sentence: "today, 08:15", "yesterday, 08:15", "Tue, 1 Dec, 08:15", with the year in another one. */
export const backupDay = (at: number, now: number): string =>
  `${dayInWords(at, now)}, ${timeInWords(at)}`;

/** The same on its own: "Today, 08:15". */
export const backupTitle = (at: number, now: number): string => capitalized(backupDay(at, now));

/** "640 KB", "18.2 MB", "1.4 GB". */
export function sizeWords(bytes: number): string {
  const megabytes = bytes / (1024 * 1024);
  if (megabytes < 1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return megabytes < 1024 ? `${toTenths(megabytes)} MB` : `${toTenths(megabytes / 1024)} GB`;
}
const toTenths = numberFormat({ minimumFractionDigits: 1, maximumFractionDigits: 1 });
