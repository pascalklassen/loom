// How numbers are written and read. Every number of a Database gets its words here, so that
// one place knows what stands between thousands and before decimals, and on which side the
// sign of a currency is.

import type { CsvNumbers, NumberLook, Property } from "@loom/contract";
import { plainNumber } from "./csv-cells.ts";

/** Whose way of writing numbers a look has: euros are written as in Germany. */
const localeFor = (look?: NumberLook): string => (look === "euro" ? "de-DE" : "en-GB");
/** Whether decimals follow a comma there, and a point parts the thousands. */
const hasComma = (look?: NumberLook): boolean => localeFor(look) === "de-DE";

const styles: Record<NumberLook, Intl.NumberFormatOptions> = {
  percent: { style: "percent" },
  euro: { style: "currency", currency: "EUR" },
  dollar: { style: "currency", currency: "USD" },
  pound: { style: "currency", currency: "GBP" },
};

/** "1,200.5", "15%", "1.200,50 €": a number in its look, as exact as `Intl` is told. */
export const inLook = (
  value: number,
  look?: NumberLook,
  options: Intl.NumberFormatOptions = {},
): string => value.toLocaleString(localeFor(look), { ...(look && styles[look]), ...options });

/** Without a number of decimals it has all it needs, money two at least; `whole` has them anyway. */
export function numberInWords(
  value: number,
  { look, decimals }: Pick<Property, "look" | "decimals">,
  whole = false,
): string {
  const isMoney = look !== undefined && look !== "percent";
  const exactly = whole ? undefined : decimals;
  // Every figure may be what was changed, also far behind the point.
  if (exactly === undefined && !isMoney)
    return inLook(value, look, { maximumSignificantDigits: 21 });
  return inLook(value, look, {
    minimumFractionDigits: exactly ?? 2,
    maximumFractionDigits: exactly ?? 20,
  });
}

/** All of a number, as `readNumber` reads it again where it is typed: "1200.5", "15%", "12,5". */
export function numberToEdit(value: number, look?: NumberLook): string {
  if (look === "percent") return `${Number((value * 100).toPrecision(15))}%`;
  const figures = String(value);
  return hasComma(look) && !figures.includes("e") ? figures.replace(".", ",") : figures;
}

/**
 * "1,200.50", "1.200,50", "12,50", "-3", "15%", "€ 9", "-US$3". Only one sign with three
 * figures behind it leaves open what is meant. "1.200 €" is then a thousand and more, as
 * euros are written, and so is "1.200" where a person types it for euros; else "1,200" is.
 * Where numbers show as percent, "15" is 15% too.
 */
export function readNumber(
  text: string,
  look?: NumberLook,
  { typed = false }: { typed?: boolean } = {},
): number | undefined {
  const isEuros = /(?:€|\bEUR)$/i.test(text) || (typed && hasComma(look) && !/[€$£]/.test(text));
  const ways: CsvNumbers[] = isEuros ? ["comma", "point"] : ["point", "comma"];
  const plain = plainNumber(text, ways[0]) ?? plainNumber(text, ways[1]);
  if (plain === null) return undefined;
  const isPercent = plain.endsWith("%") || look === "percent";
  const number = Number(plain.replace(/\s*%$/, ""));
  if (!Number.isFinite(number)) return undefined;
  // Not -0, which is kept as 0 and would look changed.
  return (isPercent ? Number((number / 100).toPrecision(15)) : number) + 0;
}
