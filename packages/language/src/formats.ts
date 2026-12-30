// How numbers and dates are written, which is a choice of its own: English texts can go
// with 1.234,50 €. One program writes in one way at a time, as it speaks one language, and
// asks here for each number and each day. Until someone chooses, that is Loom's own way,
// which Claude's tools keep to whatever the person has: numbers as in the US, and
// "5 Jan 2027", which can't be taken for another day.

import { spoken } from "./texts.ts";

export const formats = ["de-DE", "en-US"] as const;
/** Germany's way, or that of the US. */
export type Formats = (typeof formats)[number];

let chosen: Formats | null = null;

/** Which way is chosen; null is Loom's own. */
export const writtenLike = (): Formats | null => chosen;

/** Writes that way from now on, as `speak` does for the language: before a first render. */
export function writeLike(way: Formats | null): void {
  chosen = way;
}

/**
 * What `run` gives, with numbers and dates written that way: for the server, which writes
 * for the person here and for Claude there. It can't wait for anything, or what else is
 * written meanwhile would be written that way as well.
 */
export function writingLike<Given>(
  way: Formats,
  run: () => Given extends PromiseLike<unknown> ? never : Given,
): Given {
  const before = chosen;
  chosen = way;
  try {
    return run();
  } finally {
    chosen = before;
  }
}

const numbersIn = () => (chosen === "de-DE" ? "de-DE" : "en-US");
/** German months and weekdays have no form with the month first. */
const datesIn = () => (spoken() === "de-DE" ? "de-DE" : chosen === "en-US" ? "en-US" : "en-DE");

/** Whether decimals follow a comma, and a point parts the thousands. */
export const hasDecimalComma = (): boolean => numbersIn() === "de-DE";
/** Whether "5/1" is the first of May. */
export const isMonthFirst = (): boolean => chosen === "en-US";
/** The first day of a week, Monday as 1 and Sunday as 7. */
export const weekStart = (): 1 | 7 => (chosen === "en-US" ? 7 : 1);

/** A formatter for each locale it is asked for in, as making one takes long. */
const inEach = <Formatter>(make: (locale: string) => Formatter) => {
  const made = new Map<string, Formatter>();
  return (locale: string): Formatter => {
    let formatter = made.get(locale);
    if (!formatter) made.set(locale, (formatter = make(locale)));
    return formatter;
  };
};

/** Writes numbers with these options, in the way that is chosen as it is called. */
export function numberFormat(options: Intl.NumberFormatOptions = {}): (value: number) => string {
  const by = inEach((locale) => new Intl.NumberFormat(locale, options));
  return (value) => by(numbersIn()).format(value);
}

/** Writes dates with these options, in the way that is chosen as it is called. */
export function dateFormat(options: Intl.DateTimeFormatOptions): (at: number | Date) => string {
  const by = inEach((locale) => new Intl.DateTimeFormat(locale, options));
  return (at) => by(datesIn()).format(at);
}

const agoIn = inEach((locale) => new Intl.RelativeTimeFormat(locale, { numeric: "auto" }));
/** "5 minutes ago", "yesterday": words, so in the language that is spoken. */
export const agoInWords = (count: number, unit: Intl.RelativeTimeFormatUnit): string =>
  agoIn(spoken()).format(count, unit);

/** 1.234,5 and 1,234.5 */
export const inFigures = numberFormat();
/** 42 % and 42% for 0.42, without decimals. */
export const inPercent = numberFormat({ style: "percent" });
