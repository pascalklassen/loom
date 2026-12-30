// Numbers and days as programs of any country write them into a file: "1.234,56",
// "1,234.56", "03/04/2026". One cell may not say how it is meant, so many are looked at
// together, and what none of them makes sure is asked.

import type { CsvDays, CsvNumbers, Day, NumberLook } from "@loom/contract";
import { dayFrom } from "@loom/formula";
import { readDay } from "./days.ts";

const money: readonly [RegExp, NumberLook | undefined][] = [
  [/€|\bEUR\b/i, "euro"],
  [/(?:US)?\$|\bUSD\b/i, "dollar"],
  [/£|\bGBP\b/i, "pound"],
  [/\bCHF\b/i, undefined],
];

/** A number's figures and signs alone: without what it is of, and what only groups it. */
function bareNumber(cell: string): string {
  let bare = cell.trim().replaceAll("−", "-");
  for (const [sign] of money) bare = bare.replace(sign, "");
  bare = bare.trim();
  // As accountants write what is less than nothing.
  if (/^\(.*\)$/.test(bare)) bare = `-${bare.slice(1, -1).trim()}`;
  if (/^\d.*-$/.test(bare)) bare = `-${bare.slice(0, -1).trim()}`;
  return bare.replace(/^([+-])\s+/, "$1").replaceAll(/(\d)[\s'’](?=\d{3}(?!\d))/g, "$1");
}

/** What a number says of the way it is written; null for what is none. */
function wayOf(cell: string): CsvNumbers | "either" | "plain" | null {
  const bare = bareNumber(cell);
  const [, figures = ""] = /^[+-]?([\d.,]*\d)\s*%?$/.exec(bare) ?? [];
  if (figures === "") return /^[+-]?\d+(?:\.\d+)?e[+-]?\d+$/i.test(bare) ? "point" : null;
  if (/^\d+$/.test(figures)) return "plain";
  if (/^(?!0)\d{1,3}[.,]\d{3}$/.test(figures)) return "either";
  const fits = (["comma", "point"] as const).filter((way) => written[way].test(figures));
  return fits.length === 1 ? fits[0]! : null;
}
const written: Record<CsvNumbers, RegExp> = {
  comma: /^(?:[1-9]\d{0,2}(?:\.\d{3})+|\d*)(?:,\d+)?$/,
  point: /^(?:[1-9]\d{0,2}(?:,\d{3})+|\d*)(?:\.\d+)?$/,
};

export const isNumberLike = (cell: string): boolean => wayOf(cell) !== null;

/** Figures that name something, as "00412" and what is longer than any number Loom keeps whole. */
export const isCode = (cell: string): boolean => /^\d+$/.test(cell) && /^0\d|\d{16}/.test(cell);

/**
 * A number in the words `readValue` reads: "1.234,56" is "1234.56". Null for what is none,
 * or isn't written this way.
 */
export function plainNumber(cell: string, way: CsvNumbers | undefined): string | null {
  const is = wayOf(cell);
  if (is === null || is === "plain") return is && bareNumber(cell);
  if (way === undefined || (is !== "either" && is !== way)) return null;
  const bare = bareNumber(cell);
  if (/e/i.test(bare)) return bare;
  return way === "comma" ? bare.replaceAll(".", "").replace(",", ".") : bare.replaceAll(",", "");
}

/** What these amounts are of, where one of them says so. */
export function lookOf(cells: readonly string[]): NumberLook | undefined {
  const filled = cells.filter((cell) => cell !== "");
  if (filled.length > 0 && filled.every((cell) => cell.endsWith("%"))) return "percent";
  return money.find(([sign]) => filled.some((cell) => sign.test(cell)))?.[1];
}

const time = "(?:[T\\s,]+\\d{1,2}:\\d{2}.*)?";
const yearFirst = new RegExp(`^(\\d{4})([-/.])(\\d{1,2})\\2(\\d{1,2})\\.?${time}$`);
const yearLast = new RegExp(`^(\\d{1,2})([-/.])(\\d{1,2})\\2(\\d{4}|\\d{2})${time}$`);

/** Which comes first in a day; "either" where that can't be seen, null for what is no day. */
function orderOf(cell: string): CsvDays | "either" | "plain" | null {
  const found = yearLast.exec(cell);
  if (!found) return dayIn(cell, "day", "2000-01-01") === null ? null : "plain";
  const [a, b] = [Number(found[1]), Number(found[3])];
  if (Math.min(a, b) === 0 || Math.min(a, b) > 12 || Math.max(a, b) > 31) return null;
  // Whoever writes points puts the day first.
  if (found[2] === "." || a === b) return "plain";
  return a > 12 ? "day" : b > 12 ? "month" : "either";
}

export const isDayLike = (cell: string): boolean => orderOf(cell) !== null;

/** The day a cell names, with the time that may stand after it left out. */
export function dayIn(cell: string, first: CsvDays | undefined, today: Day): Day | null {
  const [, whole, , wholeMonth, wholeDay] = yearFirst.exec(cell) ?? [];
  if (whole) return asDay(whole, wholeMonth!, wholeDay!);
  const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(cell);
  if (compact) return asDay(compact[1]!, compact[2]!, compact[3]!);
  const [, a, sign, b, year] = yearLast.exec(cell) ?? [];
  if (a) {
    const way = sign === "." ? "day" : (first ?? (a === b ? "day" : undefined));
    if (way === undefined) return null;
    const century = Number(year) > (Number(today.slice(2, 4)) + 20) % 100 ? "19" : "20";
    const full = year!.length === 4 ? year! : `${century}${year}`;
    return way === "day" ? asDay(full, b!, a) : asDay(full, a, b!);
  }
  // Without its year nobody knows which day is meant.
  return /\b\d{4}\b/.test(cell) && /\p{L}/u.test(cell) ? readDay(cell, today) : null;
}

function asDay(year: string, month: string, day: string): Day | null {
  const text = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  return dayFrom(text) === null ? null : text;
}

/** What many cells say together: how they are written, or one that leaves it open. */
export type Said<Way> = { way: Way | undefined; unsure: string | undefined };

function together<Way extends string>(
  cells: Iterable<string>,
  wayIn: (cell: string) => Way | "either" | "plain" | null,
): Said<Way> {
  const counts = new Map<Way, number>();
  let unsure: string | undefined;
  for (const cell of cells) {
    const way = wayIn(cell);
    if (way === "either") unsure ??= cell;
    else if (way !== null && way !== "plain") counts.set(way, (counts.get(way) ?? 0) + 1);
  }
  const [most] = [...counts].toSorted(([, a], [, b]) => b - a);
  return { way: most?.[0], unsure: most ? undefined : unsure };
}

export const numbersIn = (cells: Iterable<string>): Said<CsvNumbers> => together(cells, wayOf);
export const daysIn = (cells: Iterable<string>): Said<CsvDays> => together(cells, orderOf);
