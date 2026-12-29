// A row's value: read from what someone typed or an agent gave, and shown in words.

import {
  maxTextValue,
  type Day,
  type Property,
  type PropertyType,
  type StoredValue,
} from "@loom/contract";
import { dayFrom } from "@loom/formula";
import { asLine } from "./conditions.ts";
import { dayInWords, readDay } from "./days.ts";

type OfType = Pick<Property, "type">;

/** The value, null for none; or why the words can't be read, in a sentence to show beside them. */
export type ReadValue = { value: StoredValue | null } | { trouble: string };

/** Reads a value from words. Nothing but spaces is an empty value. */
export function readValue({ type }: OfType, words: string, today: Day): ReadValue {
  const text = asLine(words);
  if (text === "") return { value: null };
  const value = readers[type](text, today);
  return value === undefined ? { trouble: trouble[type] } : { value };
}

/** Undefined for what can't be read. */
const readers: Record<PropertyType, (text: string, today: Day) => StoredValue | null | undefined> =
  {
    text: (text) => (text.length > maxTextValue ? undefined : text),
    number: readNumber,
    checkbox: (text) =>
      /^(?:yes|true|x|1)$/i.test(text) ? true : /^(?:no|false|0)$/i.test(text) ? null : undefined,
    date: (text, today) => readDay(text, today) ?? undefined,
  };

const trouble: Record<PropertyType, string> = {
  text: `This is longer than ${maxTextValue.toLocaleString("en-GB")} characters.`,
  number: "This isn't a number.",
  checkbox: "This is neither yes nor no.",
  date: "This isn't a day. Write it like 5 Jan.",
};

/** "1,200.50", "-3", "15%", "€ 9". A comma stands only between thousands: "1,5" could be either. */
function readNumber(text: string): number | undefined {
  const bare = text.replaceAll("−", "-").replaceAll(/^[€$£]\s*|\s*[€$£]$/g, "");
  const found = /^([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d+)?(?:e[+-]?\d+)?)\s*(%?)$/i.exec(bare);
  if (!found || !/\d/.test(found[1]!.replace(/e.*$/i, ""))) return undefined;
  const number = Number(found[1]!.replaceAll(",", ""));
  if (!Number.isFinite(number)) return undefined;
  // Not -0, which is kept as 0 and would look changed.
  return (found[2] === "%" ? Number((number / 100).toPrecision(15)) : number) + 0;
}

/**
 * What of a value a Property of this type can hold, as Loom keeps it: null when
 * it is empty, as an unticked Checkbox and a text of spaces are, and undefined
 * when it doesn't fit.
 */
export function fittingValue(
  { type }: OfType,
  value: StoredValue | null,
): StoredValue | null | undefined {
  if (value === null) return null;
  switch (type) {
    case "text":
      return typeof value === "string" && value.length <= maxTextValue
        ? asLine(value) || null
        : undefined;
    case "number":
      return typeof value === "number" && Number.isFinite(value) ? value + 0 : undefined;
    case "checkbox":
      return typeof value === "boolean" ? value || null : undefined;
    case "date":
      return typeof value === "string" && dayFrom(value) !== null ? value : undefined;
  }
}

/**
 * A value as it is shown, a day as seen from `today`; without that it is written
 * so that it still holds on another day. Empty is "", a ticked Checkbox "Yes".
 */
export function valueInWords({ type }: OfType, value: StoredValue | null, today?: Day): string {
  if (value === null || value === false) return "";
  if (value === true) return "Yes";
  if (typeof value === "number") {
    return value.toLocaleString("en-GB", { maximumFractionDigits: 4 });
  }
  return type === "date" ? dayInWords(value, today) : value;
}

/** What stands in the field where a value is changed: all of it, as `readValue` reads it again. */
export function valueToEdit({ type }: OfType, value: StoredValue | null): string {
  if (value === null || value === false) return "";
  if (value === true) return "Yes";
  return type === "date" ? dayInWords(String(value)) : String(value);
}
