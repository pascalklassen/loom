// A row's value: read from what someone typed or an agent gave, and shown in words.

import {
  maxInValue,
  maxTextValue,
  typedAddress,
  type Day,
  type NumberLook,
  type Property,
  type PropertyType,
  type StoredValue,
} from "@loom/contract";
import { dayFrom } from "@loom/formula";
import { asLine } from "./conditions.ts";
import { dayInWords, readDay } from "./days.ts";
import type { Gives } from "./formulas.ts";
import { hasOptions, heldValue, optionNamed, optionOf } from "./options.ts";

/** What of a Property its values go by; `options` for one that has them. */
type OfType = Pick<Property, "type" | "options" | "single" | "look" | "decimals"> & Gives;

/** The type a Property's values are shown, asked for and sorted by: a Formula's by what it gives. */
export const shownType = ({ type, gives }: Pick<Property, "type"> & Gives): PropertyType =>
  type === "formula" ? (gives ?? type) : type;

/** Whether its values are days: a Date's, or those of a Formula that gives one. */
export const givesDays = (property: Pick<Property, "type"> & Gives): boolean =>
  shownType(property) === "date";

/** The value, null for none; or why the words can't be read, in a sentence to show beside them. */
export type ReadValue = { value: StoredValue | null } | { trouble: string };

/** Reads a value from words. Nothing but spaces is an empty value. */
export function readValue(property: OfType, words: string, today: Day): ReadValue {
  const text = asLine(words);
  if (text === "") return { value: null };
  const { type } = property;
  const value = readers[type](text, today, property);
  return value === undefined ? { trouble: trouble[type] } : { value };
}

const byName = (property: OfType, name: string) => optionNamed(property, name)?.id;

/** Undefined for what can't be read. */
const readers: Record<
  PropertyType,
  (text: string, today: Day, property: OfType) => StoredValue | null | undefined
> = {
  text: (text) => (text.length > maxTextValue ? undefined : text),
  number: (text, _, { look }) => readNumber(text, look),
  checkbox: (text) =>
    /^(?:yes|true|x|1)$/i.test(text) ? true : /^(?:no|false|0)$/i.test(text) ? null : undefined,
  date: (text, today) => readDay(text, today) ?? undefined,
  web: (text) => addressIn(text),
  choice: (name, _, property) => byName(property, name),
  status: (name, _, property) => byName(property, name),
  // "Beans, Peas", though a name of its own may have a comma.
  tags: (text, _, property) => {
    const whole = byName(property, text);
    if (whole !== undefined) return [whole];
    const each = text.split(",").map((name) => byName(property, name));
    return each.includes(undefined) ? undefined : [...new Set(each as string[])];
  },
  // No two Pages need to have different titles: whoever asks finds out which is meant.
  pages: () => undefined,
  formula: () => undefined,
  button: () => undefined,
};

const trouble: Record<PropertyType, string> = {
  text: `This is longer than ${maxTextValue.toLocaleString("en-GB")} characters.`,
  number: "This isn't a number.",
  checkbox: "This is neither yes nor no.",
  date: "This isn't a day. Write it like 5 Jan.",
  web: "This isn't a web address.",
  choice: "There is no such value.",
  tags: "There is no such value.",
  status: "There is no such status.",
  pages: "This isn't a Page.",
  formula: "Loom works this out itself.",
  button: "A Button holds no value.",
};

/** The address as it is kept, or undefined for one that nothing may open. */
function addressIn(text: string): string | undefined {
  const address = typedAddress(text);
  return address === null || address.length > maxTextValue ? undefined : address;
}

/**
 * "1,200.50", "-3", "15%", "€ 9", "-US$3". A comma stands only between thousands: "1,5"
 * could be either. Where numbers show as percent, "15" is 15% too.
 */
function readNumber(text: string, look?: NumberLook): number | undefined {
  const bare = text
    .replaceAll("−", "-")
    .replaceAll(/^(-?)(?:[€£]|(?:US)?\$)\s*|\s*(?:[€£]|(?:US)?\$)$/g, "$1");
  const found = /^([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d+)?(?:e[+-]?\d+)?)\s*(%?)$/i.exec(bare);
  if (!found || !/\d/.test(found[1]!.replace(/e.*$/i, ""))) return undefined;
  const number = Number(found[1]!.replaceAll(",", ""));
  if (!Number.isFinite(number)) return undefined;
  // Not -0, which is kept as 0 and would look changed.
  const isPercent = found[2] === "%" || look === "percent";
  return (isPercent ? Number((number / 100).toPrecision(15)) : number) + 0;
}

/**
 * What of a value a Property of this type can hold, as Loom keeps it: null when
 * it is empty, as an unticked Checkbox and a text of spaces are, and undefined
 * when it doesn't fit. Of the links a row holds already some may stay, though its
 * Property takes only one by now: a row in the Trash doesn't keep it from that limit.
 */
export function fittingValue(
  property: OfType,
  value: StoredValue | null,
  held: StoredValue | null = null,
): StoredValue | null | undefined {
  if (value === null) return null;
  switch (property.type) {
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
    case "web":
      if (typeof value !== "string") return undefined;
      return asLine(value) === "" ? null : addressIn(asLine(value));
    case "choice":
    case "status":
      return optionOf(property, value) ? value : undefined;
    case "tags": {
      const ids = eachOnce(value);
      return ids?.every((id) => optionOf(property, id)) ? listOrNull(ids) : undefined;
    }
    case "pages": {
      const ids = eachOnce(value);
      const isLess = ids?.every((id) => listIn(held).includes(id));
      return !ids || (property.single && ids.length > 1 && !isLess) ? undefined : listOrNull(ids);
    }
    case "formula":
    case "button":
      return undefined;
  }
}

const eachOnce = (value: StoredValue): string[] | undefined =>
  Array.isArray(value) && value.length <= maxInValue ? [...new Set(value)] : undefined;
const listOrNull = (ids: string[]) => (ids.length > 0 ? ids : null);

/** What is known around a value while it is put in words. */
export interface Around {
  /** Days are seen from here; without it they are written so that they hold on another day too. */
  today?: Day | undefined;
  /** What a Page is called; without it a Page has no words. */
  titleOf?: ((pageId: string) => string) | undefined;
  /** Whether a number says all its decimals, however many its Property shows. */
  whole?: boolean | undefined;
}

/**
 * A value as it is shown. Empty is "", and a ticked Checkbox "Yes". One that isn't ticked
 * is as good as empty, but a Formula says "No": it can be empty too.
 */
export function valueInWords(
  property: OfType,
  value: StoredValue | null,
  { today, titleOf, whole }: Around = {},
): string {
  if (value === null) return "";
  if (value === false) return property.type === "formula" ? "No" : "";
  if (value === true) return "Yes";
  if (typeof value === "number") return numberInWords(value, property, whole);
  switch (shownType(property)) {
    case "date":
      return dayInWords(String(value), today);
    case "web":
      return siteOf(String(value));
    case "choice":
    case "status":
      return optionOf(property, value)?.name ?? "";
    case "tags":
      return listIn(heldValue(property, value))
        .map((id) => optionOf(property, id)!.name)
        .join(", ");
    case "pages":
      return listIn(value)
        .flatMap((id) => titleOf?.(id) || [])
        .join(", ");
    default:
      return String(value);
  }
}

/** What a look is called where the person picks one. */
export const lookNames: Record<NumberLook, string> = {
  percent: "Percent",
  euro: "Euro",
  dollar: "Dollar",
  pound: "Pound",
};
/** How each look is written, as `Intl` takes it. */
export const numberStyles: Record<NumberLook, Intl.NumberFormatOptions> = {
  percent: { style: "percent" },
  euro: { style: "currency", currency: "EUR" },
  dollar: { style: "currency", currency: "USD" },
  pound: { style: "currency", currency: "GBP" },
};

/** "1,200.5", "15%", "€6.50". Without a number of decimals it has all it needs, money two at least. */
function numberInWords(value: number, { look, decimals }: OfType, whole = false): string {
  const isMoney = look !== undefined && look !== "percent";
  const exactly = whole ? undefined : decimals;
  // Every figure may be what was changed, also far behind the point.
  if (exactly === undefined && !isMoney) {
    const style = look ? numberStyles[look] : {};
    return value.toLocaleString("en-GB", { ...style, maximumSignificantDigits: 21 });
  }
  return value.toLocaleString("en-GB", {
    ...(look ? numberStyles[look] : {}),
    minimumFractionDigits: exactly ?? 2,
    maximumFractionDigits: exactly ?? 20,
  });
}

/** The ids in a value that is a list; none in any other. */
export const listIn = (value: StoredValue | null | undefined): readonly string[] =>
  Array.isArray(value) ? value : [];

/** An address without what every one starts with: "example.com/beans". */
const siteOf = (address: string) =>
  address.replace(/^(?:https?:\/\/(?:www\.)?|mailto:|tel:)/, "").replace(/\/$/, "");

/**
 * What stands in the field where a value is changed: all of it, as `readValue`
 * reads it again. What is picked from a list isn't typed, but for its name.
 */
export function valueToEdit(property: OfType, value: StoredValue | null): string {
  if (value === null || value === false) return "";
  if (value === true) return "Yes";
  if (property.type === "date" || hasOptions(property.type) || property.type === "pages") {
    return valueInWords(property, value);
  }
  if (typeof value === "number" && property.look === "percent") {
    return `${Number((value * 100).toPrecision(15))}%`;
  }
  return String(value);
}
