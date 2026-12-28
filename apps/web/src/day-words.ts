// A day and a time of day in words, as the person's own language writes them.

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

/** Within a sentence: "today", "yesterday", "Tue, 1 Dec", with the year in another one. */
export function dayInWords(at: number, now: number): string {
  const date = new Date(at);
  const today = new Date(now);
  const isDaysBack = (days: number) =>
    date.toDateString() ===
    new Date(today.getFullYear(), today.getMonth(), today.getDate() - days).toDateString();
  if (isDaysBack(0)) return "today";
  if (isDaysBack(1)) return "yesterday";
  return (date.getFullYear() === today.getFullYear() ? dayFormat : yearFormat).format(date);
}

/** "08:15" */
export const timeInWords = (at: number): string => timeFormat.format(at);

/** On its own: "Today". */
export const capitalized = (words: string): string =>
  words.charAt(0).toUpperCase() + words.slice(1);
