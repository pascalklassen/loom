// A backup in words: when it was made, and how large it is.

const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });
const dayFormat = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  day: "numeric",
  month: "short",
});
const yearFormat = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
  year: "numeric",
});

/** Within a sentence: "today, 08:15", "yesterday, 08:15", "Tue, 1 Dec, 08:15", with the year in another one. */
export function backupDay(at: number, now: number): string {
  const date = new Date(at);
  const today = new Date(now);
  const isDaysBack = (days: number) =>
    date.toDateString() ===
    new Date(today.getFullYear(), today.getMonth(), today.getDate() - days).toDateString();
  const day = isDaysBack(0)
    ? "today"
    : isDaysBack(1)
      ? "yesterday"
      : (date.getFullYear() === today.getFullYear() ? dayFormat : yearFormat).format(date);
  return `${day}, ${timeFormat.format(date)}`;
}

/** The same on its own: "Today, 08:15". */
export function backupTitle(at: number, now: number): string {
  const day = backupDay(at, now);
  return day.charAt(0).toUpperCase() + day.slice(1);
}

/** "640 KB", "18.2 MB", "1.4 GB". */
export function sizeWords(bytes: number): string {
  const megabytes = bytes / (1024 * 1024);
  if (megabytes < 1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return megabytes < 1024 ? `${megabytes.toFixed(1)} MB` : `${(megabytes / 1024).toFixed(1)} GB`;
}
