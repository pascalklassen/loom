// What a formula works with, value by value: the kinds, what is the same as
// what, what can't be worked out, and days.
//
// While a formula is worked out, a value is a number, a text, or true or false;
// a Date is the number of days since 1970, a Page its id. The kind of each part
// is known beforehand, so a value doesn't carry it. Empty is null.

import { t, inFigures } from "@loom/language";

export type KindName = "number" | "text" | "date" | "checkbox" | "pages";

/** Excel's codes, as far as a Formula can give them. */
export type ErrorCode = "#DIV/0!" | "#VALUE!" | "#NUM!" | "#N/A" | "#CALC!";

/** A value that can't be worked out: Excel's code, and why in a sentence. */
export class Failed {
  readonly code: ErrorCode;
  readonly #why: () => string;
  constructor(code: ErrorCode, why: () => string) {
    this.code = code;
    this.#why = why;
  }
  /** Said when it is read, in the language of then. */
  get why(): string {
    return this.#why();
  }
}
/**
 * What a Property for one Page gives that holds several: a row that comes back keeps its
 * links. Which of them is meant nobody knows, so nothing can be read through it. The Pages
 * themselves can still be shown and counted, so until then it has them.
 */
export class SeveralPages extends Failed {
  readonly pages: readonly string[] | undefined;
  constructor(why: () => string, pages?: readonly string[]) {
    super("#VALUE!", why);
    this.pages = pages;
  }
}

/** What becomes of a value that failed in whatever is worked out from it: its Pages are no answer there. */
export const passedOn = (failed: Failed): Failed =>
  failed instanceof SeveralPages && failed.pages ? new SeveralPages(() => failed.why) : failed;

/**
 * Whether a value was to be read through one of several Pages. Counting passes over other
 * values that failed, as in Excel, but over this one it would leave Pages out unsaid.
 */
export const isUntold = (value: One): value is SeveralPages =>
  value instanceof SeveralPages && !value.pages;

const divides = new Failed("#DIV/0!", () => t("formula.failed.divides"));
const noAverage = new Failed("#DIV/0!", () => t("formula.failed.noAverage"));
const tooLarge = new Failed("#NUM!", () => t("formula.failed.tooLarge"));
const noNumber = new Failed("#NUM!", () => t("formula.failed.noNumber"));
const noDay = new Failed("#NUM!", () => t("formula.failed.noDay"));
const shortYear = new Failed("#NUM!", () => t("formula.failed.shortYear"));
const noWeekday = new Failed("#NUM!", () => t("formula.failed.noWeekday"));
const tooLong = new Failed("#VALUE!", () =>
  t("formula.failed.tooLong", { most: inFigures(longestText) }),
);
const lessThanNone = new Failed("#VALUE!", () => t("formula.failed.lessThanNone"));
const noTurn = new Failed("#VALUE!", () => t("formula.failed.noTurn"));
const noneTrue = new Failed("#N/A", () => t("formula.failed.noneTrue"));
const notAmong = new Failed("#N/A", () => t("formula.failed.notAmong"));
const tooMuch = new Failed("#CALC!", () => t("formula.failed.tooMuch"));
export const failures = {
  divides,
  noAverage,
  tooLarge,
  noNumber,
  noDay,
  shortYear,
  noWeekday,
  tooLong,
  lessThanNone,
  noTurn,
  noneTrue,
  notAmong,
  tooMuch,
};

export type One = number | string | boolean | Failed | null;
export type Value = One | readonly One[];

// ---------------------------------------------------------------- texts

/** Excel's own limit for one text. */
export const longestText = 32_767;

/** A text that a formula made. One without letters is empty, like an empty Property. */
export function madeText(text: string): string | Failed | null {
  if (text.length > longestText) return tooLong;
  return text === "" ? null : text;
}

/** How two texts are compared, as in Excel: capitals don't count, and ß is ss. */
export const folded = (text: string) => text.normalize("NFC").toLowerCase().toUpperCase();

/** A number as text: 15 digits, as in Excel. */
export function numberAsText(number: number): string {
  const text = String(Number(number.toPrecision(15)));
  const power = /^(.*)e([+-])(\d+)$/.exec(text);
  return power ? `${power[1]}E${power[2]}${power[3]!.padStart(2, "0")}` : text;
}

/** One value as text, where a formula joins it to others. */
export function asText(value: Exclude<One, Failed>, of: KindName | "nothing"): string {
  if (value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  return of === "date" ? dayAsText(value) : numberAsText(value);
}

// The order of words in a dictionary, the same on every computer.
const inOrder = new Intl.Collator("en", { sensitivity: "accent" });

// ---------------------------------------------------------------- comparing

/** Excel looks at 15 digits, so 0.1+0.2 is 0.3. */
export function sameNumber(a: number, b: number): boolean {
  if (a === b) return true;
  if (Math.abs(a - b) > Math.abs(a) * 1e-14) return false;
  return a.toPrecision(15) === b.toPrecision(15);
}

type Filled = number | string | boolean;
function same(a: Filled | null, b: Filled | null, of: KindName | "nothing"): boolean {
  if (a === b) return true;
  // Empty is the same as nothing but empty.
  if (a === null || b === null) return false;
  if (typeof a === "number") return sameNumber(a, b as number);
  // Ids of Pages are what they are.
  return of === "text" && folded(a as string) === folded(b as string);
}
function less(a: Filled | null, b: Filled | null): boolean {
  // Never true with an empty value, so a Task without a due date is never overdue.
  if (a === null || b === null) return false;
  if (typeof a === "string") return inOrder.compare(a, b as string) < 0;
  if (typeof a === "number") return a < (b as number) && !sameNumber(a, b as number);
  return a < b;
}

export type Comparison = "=" | "<>" | "<" | ">" | "<=" | ">=";
export type Compare = (a: Filled | null, b: Filled | null) => boolean;
/** `alike` can tell in a way of its own whether two are the same. */
export function comparing(
  sign: Comparison,
  of: KindName | "nothing",
  alike: Compare = (a, b) => same(a, b, of),
): Compare {
  switch (sign) {
    case "=":
      return alike;
    case "<>":
      return (a, b) => !alike(a, b);
    case "<":
      return less;
    case ">":
      return (a, b) => less(b, a);
    case "<=":
      return (a, b) => less(a, b) || (a !== null && alike(a, b));
    case ">=":
      return (a, b) => less(b, a) || (a !== null && alike(a, b));
  }
}

// ---------------------------------------------------------------- days

const daysIn = (year: number, month: number) =>
  month === 2
    ? year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
      ? 29
      : 28
    : month === 4 || month === 6 || month === 9 || month === 11
      ? 30
      : 31;

/** The days from 1970 to one; the arithmetic is the one of the calendar alone, no clock's. */
function dayNumber(year: number, month: number, day: number): number {
  const shifted = month <= 2 ? year - 1 : year;
  const era = Math.floor(shifted / 400);
  const inEra = shifted - era * 400;
  const inYear = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const before = inEra * 365 + Math.floor(inEra / 4) - Math.floor(inEra / 100) + inYear;
  return era * 146_097 + before - 719_468;
}

export interface Day {
  year: number;
  month: number;
  day: number;
}
export function dayOf(number: number): Day {
  const shifted = number + 719_468;
  const era = Math.floor(shifted / 146_097);
  const inEra = shifted - era * 146_097;
  const years = Math.floor(
    (inEra - Math.floor(inEra / 1460) + Math.floor(inEra / 36_524) - Math.floor(inEra / 146_096)) /
      365,
  );
  const inYear = inEra - (365 * years + Math.floor(years / 4) - Math.floor(years / 100));
  const part = Math.floor((5 * inYear + 2) / 153);
  const month = part < 10 ? part + 3 : part - 9;
  return {
    year: years + era * 400 + (month <= 2 ? 1 : 0),
    month,
    day: inYear - Math.floor((153 * part + 2) / 5) + 1,
  };
}

const firstDay = dayNumber(1, 1, 1);
const lastDay = dayNumber(9999, 12, 31);
/** A day a formula came to. */
export function madeDay(number: number): number | Failed {
  const whole = Math.floor(number);
  return whole >= firstDay && whole <= lastDay ? whole : noDay;
}
/** The day of a month counted on from one; with `day` left out its last. */
export function dayInMonth(year: number, month: number, day?: number): number | Failed {
  const months = year * 12 + month - 1;
  if (!Number.isFinite(months) || Math.abs(months) > 200_000) return noDay;
  const [there, inYear] = [Math.floor(months / 12), (((months % 12) + 12) % 12) + 1];
  if (day === undefined) return madeDay(dayNumber(there, inYear, daysIn(there, inYear)));
  return madeDay(dayNumber(there, inYear, 1) + day - 1);
}
export const lastOfMonth = daysIn;

/** "2026-12-28" as a day, or null when it isn't one. */
export function dayFrom(text: string): number | null {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!parts) return null;
  const [year, month, day] = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > daysIn(year, month)) return null;
  return dayNumber(year, month, day);
}
const two = (part: number) => String(part).padStart(2, "0");
export function dayAsText(number: number): string {
  const { year, month, day } = dayOf(number);
  return `${String(year).padStart(4, "0")}-${two(month)}-${two(day)}`;
}
