// How long ago a commit was made, as recent commits show it.

import { agoInWords, dateFormat, t } from "@loom/language";

const dayFormat = dateFormat({ day: "numeric", month: "short" });
const yearFormat = dateFormat({ day: "numeric", month: "short", year: "numeric" });

/** "just now", "5 minutes ago", "3 hours ago", "yesterday", "4 days ago", "12 Mar". */
export function commitAge(at: number, now = Date.now()): string {
  const seconds = Math.round((at - now) / 1000);
  if (seconds > -60) return t("days.justNow");
  const minutes = Math.round(seconds / 60);
  if (minutes > -60) return agoInWords(minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (hours > -24) return agoInWords(hours, "hour");
  const days = Math.round(hours / 24);
  if (days > -7) return agoInWords(days, "day");
  return new Date(at).getFullYear() === new Date(now).getFullYear()
    ? dayFormat(at)
    : yearFormat(at);
}
