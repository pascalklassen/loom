// A row's value: read from what someone typed or an agent gave, and shown in words.

import {
  dateOf,
  fileHeld,
  maxInValue,
  maxTextValue,
  spanOf,
  typedAddress,
  type Day,
  type HeldFile,
  type NumberLook,
  type Property,
  type PropertyType,
  type StoredValue,
} from "@loom/contract";
import { t } from "@loom/language";
import { asLine } from "./conditions.ts";
import { dateInWords, readDate } from "./dates.ts";
import { remindersInWords } from "./reminder-words.ts";
import type { Gives } from "./formulas.ts";
import { idInWords, inLook, numberInWords, numberToEdit, readId, readNumber } from "./numbers.ts";
import { hasOptions, heldValue, optionNamed, optionOf } from "./options.ts";

/** What of a Property its values go by; `options` for one that has them. */
type OfType = Pick<Property, "type" | "options" | "single" | "look" | "decimals" | "prefix"> &
  Gives;

/** Whether it says when a row was made or last changed, which its Page knows and nobody sets. */
export const isStamp = ({ type }: Pick<Property, "type">): boolean =>
  type === "created" || type === "edited";

/**
 * The type a Property's values are shown, asked for and sorted by: a Formula's by what it
 * gives, and when a row was made or changed is a Date with a time.
 */
export const shownType = (property: Pick<Property, "type"> & Gives): PropertyType => {
  if (isStamp(property)) return "date";
  return property.type === "formula" ? (property.gives ?? property.type) : property.type;
};

/** Whether its values are days: a Date's, or those of a Formula that gives one. */
export const givesDays = (property: Pick<Property, "type"> & Gives): boolean =>
  shownType(property) === "date";

/** Whether they are days that someone plans by, which can be due and be reminded of: not when a row was made. */
export const plansDays = (property: Pick<Property, "type"> & Gives): boolean =>
  givesDays(property) && !isStamp(property);

/** The value, null for none; or why the words can't be read, in a sentence to show beside them. */
export type ReadValue = { value: StoredValue | null } | { trouble: string };

/** Reads a value from words. Nothing but spaces is an empty value. */
export function readValue(property: OfType, words: string, today: Day): ReadValue {
  const text = asLine(words);
  if (text === "") return { value: null };
  const { type } = property;
  const value = readers[type](text, today, property);
  return value === undefined ? { trouble: troubleOf(type) } : { value };
}

/**
 * The same of what a person types in its place, where `valueToEdit` stood. Only a number can
 * differ: for euros "1.200" is a thousand and more, while an agent writes 1.2 like that.
 */
export function readTyped(property: OfType, words: string, today: Day): ReadValue {
  const text = asLine(words);
  if (property.type !== "number" || text === "") return readValue(property, words, today);
  const value = readNumber(text, property.look, { typed: true });
  return value === undefined ? { trouble: troubleOf("number") } : { value };
}

const byName = (property: OfType, name: string) => optionNamed(property, name)?.id;

/** In either language, whichever is spoken. */
const yes = /^(?:yes|true|ja|wahr|x|1)$/i;
const no = /^(?:no|false|nein|falsch|0)$/i;

/** Undefined for what can't be read. */
const readers: Record<
  PropertyType,
  (text: string, today: Day, property: OfType) => StoredValue | null | undefined
> = {
  text: (text) => (text.length > maxTextValue ? undefined : text),
  number: (text, _, { look }) => readNumber(text, look),
  checkbox: (text) => (yes.test(text) ? true : no.test(text) ? null : undefined),
  date: (text, today) => readDate(text, today) ?? undefined,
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
  // Nor does a name say which file: they are added themselves.
  files: () => undefined,
  formula: () => undefined,
  button: () => undefined,
  id: (text, _, property) => readId(text, property),
  created: () => undefined,
  edited: () => undefined,
};

/** Why what was typed can't be read. */
function troubleOf(type: PropertyType): string {
  switch (type) {
    case "text":
      return t("databases.trouble.textTooLong", { most: inLook(maxTextValue) });
    case "number":
    case "id":
      return t("databases.trouble.notANumber");
    case "checkbox":
      return t("databases.trouble.notYesOrNo");
    case "date":
      return t("databases.trouble.notADayLike");
    case "web":
      return t("databases.trouble.notAnAddress");
    case "choice":
    case "tags":
      return t("databases.trouble.noSuchValue");
    case "status":
      return t("databases.trouble.noSuchStatus");
    case "pages":
      return t("databases.trouble.notAPage");
    case "files":
      return t("databases.trouble.notAFile");
    case "formula":
      return t("databases.trouble.workedOut");
    case "button":
      return t("databases.trouble.buttonHoldsNothing");
    case "created":
    case "edited":
      return t("databases.trouble.loomNotes");
  }
}

/** The address as it is kept, or undefined for one that nothing may open. */
function addressIn(text: string): string | undefined {
  const address = typedAddress(text);
  return address === null || address.length > maxTextValue ? undefined : address;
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
    case "date": {
      const span = spanOf(value);
      return span ? dateOf(span) : undefined;
    }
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
    // What its Database gave it. That nobody sets one says whoever changes a row.
    case "id":
      return Number.isInteger(value) && Number(value) > 0 ? value : undefined;
    case "files": {
      const files = eachOnce(value);
      if (!files?.every((each) => fileHeld(each))) return undefined;
      // The same content twice is one file, whatever it is called.
      const byId = Map.groupBy(files, (each) => fileHeld(each)!.id);
      return listOrNull([...byId.values()].map(([first]) => first!));
    }
    case "formula":
    case "button":
    case "created":
    case "edited":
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
  /** Whether all of it is said: a number's every decimal, and a Date's own reminder. */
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
  if (value === false) return property.type === "formula" ? t("databases.no") : "";
  if (value === true) return t("databases.yes");
  if (property.type === "id" && typeof value === "number") return idInWords(value, property);
  if (typeof value === "number") return numberInWords(value, property, whole);
  switch (shownType(property)) {
    case "date":
      return whole ? dateInFull(String(value), today) : dateInWords(String(value), today);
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
    case "files":
      return filesHeld(value)
        .map(({ name }) => name)
        .join(", ");
    default:
      return String(value);
  }
}

/** A Date with the reminder it has of its own, which where rows are seen is only a sign. */
function dateInFull(value: string, today: Day | undefined): string {
  const words = dateInWords(value, today);
  const own = spanOf(value)?.remind;
  if (!own) return words;
  return t("databases.reminders.with", { date: words, when: remindersInWords([own]) });
}

/** What a look is called where the person picks one. */
export const lookName = (look: NumberLook): string => t(`databases.looks.${look}`);

/** The ids in a value that is a list; none in any other. */
export const listIn = (value: StoredValue | null | undefined): readonly string[] =>
  Array.isArray(value) ? value : [];

/** The files in a value of files, in order; none in any other. */
export const filesHeld = (value: StoredValue | null | undefined): HeldFile[] =>
  listIn(value).flatMap((each) => fileHeld(each) ?? []);

/** An address without what every one starts with: "example.com/beans". */
export const siteOf = (address: string) =>
  address.replace(/^(?:https?:\/\/(?:www\.)?|mailto:|tel:)/, "").replace(/\/$/, "");

/**
 * What stands in the field where a value is changed: all of it, as `readTyped`
 * reads it again. What is picked from a list isn't typed, but for its name.
 */
export function valueToEdit(property: OfType, value: StoredValue | null): string {
  if (value === null || value === false) return "";
  if (value === true) return t("databases.yes");
  if (["date", "id"].includes(property.type) || hasOptions(property.type) || Array.isArray(value)) {
    return valueInWords(property, value);
  }
  return typeof value === "number" ? numberToEdit(value, property.look) : String(value);
}
