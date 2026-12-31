// A Property as another type: what it is set up with then, what each of its values
// becomes, and which don't fit. The window asks and the server changes by the same
// rules; so does whoever goes back to an old setup, whose kind is known already.

import {
  maxOptionName,
  maxOptions,
  type ButtonSet,
  type Rule,
  type Day,
  type Option,
  type Property,
  type PropertyKind,
  type PropertyType,
  type StoredValue,
} from "@loom/contract";
import { t } from "@loom/language";
import { withoutReminder } from "./dates.ts";
import { isSettable, isWorkedOut } from "./buttons.ts";
import { asLine } from "./conditions.ts";
import {
  freeOptionName,
  hasOptions,
  optionNamed,
  optionOf,
  optionsOf,
  partName,
  positionAtEnd,
  settled,
  startOf,
} from "./options.ts";
import { typeTrouble } from "./properties.ts";
import { takesFill } from "./fill.ts";
import { takesRules } from "./rules.ts";
import { fittingValue, readTyped, valueInWords } from "./values.ts";

/** Why a Property can't get this type, beside its name; null when it can, or has it. */
export function kindTrouble(
  property: Property,
  to: PropertyType,
  properties: readonly Property[],
): string | null {
  if (property.type === to) return null;
  if (staysAsItIs(property.type) || staysAsItIs(to)) return t("databases.trouble.onlyForNew");
  return typeTrouble(
    to,
    properties.filter(({ id }) => id !== property.id),
  );
}

/**
 * What no Property becomes, nor stops being. What a link leads to is no word, and no word
 * says which Page it means, or which file; what a Formula gives was never kept, nor when a
 * row was made or changed; a Button has no values, and an ID is a number
 * that Loom gave.
 */
export const staysAsItIs = (type: PropertyType): boolean =>
  type === "pages" || type === "files" || !isSettable({ type });

/** A value in words, whole, so that nothing is lost on the way to another type but a reminder. */
function wordsOf(kind: PropertyKind, value: StoredValue): string {
  if (kind.type === "web") return String(value);
  const kept = kind.type === "date" ? withoutReminder(String(value)) : value;
  return valueInWords(kind, kept, { whole: true });
}

/** What a Choice's, Tags' or a Status's value would be called; several, each once, for Tags. */
function namesFor(from: PropertyKind, to: PropertyType, value: StoredValue): string[] {
  const words = asLine(wordsOf(from, value));
  if (to !== "tags" || from.type !== "text") return words ? [words] : [];
  return words.split(",").flatMap((each) => asLine(each) || []);
}

const isName = (name: string) => name.length <= maxOptionName;

/**
 * What a Property is set up with as another type: a value for each different one that
 * `held`, all that its rows hold, needs. Those that it had stay the ones they are, a
 * Choice's under To do when it becomes a Status, since nobody knows yet which mean more.
 */
export function anotherType(
  from: PropertyKind,
  type: PropertyType,
  held: readonly StoredValue[],
  newId: () => string,
): PropertyKind {
  const had = from.options ?? [];
  const fill = from.fill && takesFill({ type }) ? { fill: from.fill } : {};
  if (!hasOptions(type)) {
    if (had.length === 0) return { type, ...fill };
    return { type, ...fill, options: had.map((each) => ({ ...withoutPart(each), deleted: true })) };
  }
  const part = type === "status" ? ({ part: "todo" } as const) : {};
  // Its values stay the ones they are, and so what follows from them.
  const kind = {
    type,
    options: had.map((each): Option => ({ ...withoutPart(each), ...part })),
    ...(from.rules?.length && takesRules({ type }) ? { rules: from.rules } : {}),
    ...fill,
  };
  if (!hasOptions(from.type)) {
    const named = new Set<string>();
    for (const name of held.flatMap((value) => namesFor(from, type, value))) {
      // The same text again needs no look at all that there are.
      if (named.has(name) || !isName(name)) continue;
      named.add(name);
      if (optionNamed(kind, name)) continue;
      if (optionsOf(kind).length >= maxOptions) break;
      const again = optionNamed({ options: undeleted(kind.options) }, name);
      if (again) kind.options = kind.options.map((each) => (each.id === again.id ? again : each));
      else kind.options.push(newOption(kind, name, newId));
    }
  }
  if (type !== "status") return kind;
  if (optionsOf(kind).length === 0) {
    return { type, options: [...kind.options, ...startOf("status", newId).options!] };
  }
  for (const other of ["doing", "done"] as const) {
    const name = freeOptionName(partName(other), kind);
    kind.options.push({ ...newOption(kind, name, newId), part: other });
  }
  return kind;
}

const withoutPart = ({ part: _part, ...option }: Option): Option => option;
const undeleted = (options: readonly Option[] = []): Option[] =>
  options.map((each) => ({ ...each, deleted: false }));

const newOption = (
  kind: Pick<PropertyKind, "type" | "options">,
  name: string,
  newId: () => string,
): Option => ({
  id: newId(),
  position: positionAtEnd(kind),
  name,
  ...(kind.type === "status" ? { part: "todo" } : {}),
  deleted: false,
});

/**
 * What a value becomes when its Property goes from one kind to another: null when it
 * is empty then, as "No" is for a Checkbox, and undefined when it doesn't fit.
 */
export function converted(
  from: PropertyKind,
  to: PropertyKind,
  value: StoredValue | null,
  today: Day,
): StoredValue | null | undefined {
  if (value === null) return null;
  if (hasOptions(to.type)) return pickedIn(from, to, value);
  if (from.type === to.type) return fittingValue(to, value);
  const words = wordsOf(from, value);
  switch (to.type) {
    case "number":
      if (from.type === "checkbox") return 1;
      // Words are read alike whatever the number looks like then.
      return from.type === "date" ? undefined : read({ type: "number" }, words, today);
    case "date":
      return from.type === "number" ? undefined : read(to, words, today);
    case "pages":
    case "files":
    case "formula":
    case "button":
    case "id":
    case "created":
    case "edited":
      return undefined;
    default:
      return read(to, words, today);
  }
}

const read = (kind: PropertyKind, words: string, today: Day) => {
  const found = readTyped(kind, words, today);
  return "value" in found ? found.value : undefined;
};

/**
 * The Buttons and rules that set a Property which became another type, with what they set
 * become that too. What has no place there stays as it is, and is skipped.
 */
export function setsPutRight(
  properties: readonly Property[],
  id: string,
  { from, to }: { from: PropertyKind; to: PropertyKind },
  today: Day,
): ({ id: string; field: "sets"; to: ButtonSet[] } | { id: string; field: "rules"; to: Rule[] })[] {
  const right = (sets: readonly ButtonSet[]) =>
    sets.map((set): ButtonSet => {
      if (set.property !== id || set.to === null || isWorkedOut(set.to)) return set;
      return { ...set, to: converted(from, to, set.to, today) ?? set.to };
    });
  return properties.flatMap((each) => {
    if (each.deleted) return [];
    const sets = right(each.sets ?? []);
    const rules = (each.rules ?? []).map((rule) => ({ ...rule, sets: right(rule.sets) }));
    return [
      ...(isDeepSame(sets, each.sets ?? [])
        ? []
        : [{ id: each.id, field: "sets" as const, to: sets }]),
      ...(isDeepSame(rules, each.rules ?? [])
        ? []
        : [{ id: each.id, field: "rules" as const, to: rules }]),
    ];
  });
}
const isDeepSame = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The values of a Choice, Tags or a Status that say the same: by id, or by name. */
function pickedIn(
  from: PropertyKind,
  to: PropertyKind,
  value: StoredValue,
): StoredValue | undefined {
  const has = [value].flat().map(String);
  const asked = hasOptions(from.type)
    ? optionsOf(from).filter(({ id }) => has.includes(id))
    : namesFor(from, to.type, value).map((name) => ({ id: "", name }));
  if (asked.length === 0) return undefined;
  const found = asked.map(({ id, name }) => (optionOf(to, id) ?? optionNamed(to, name))?.id);
  if (found.includes(undefined)) return undefined;
  const ids = [...new Set(found as string[])];
  return to.type === "tags" ? ids : ids.length === 1 ? ids[0] : undefined;
}

/**
 * What a Property is set up with to be again what it once was. Values it got since stay
 * known, as deleted ones, so that a status that goes leaves its Tasks in the same part.
 */
export function kindAgain(then: PropertyKind, now: PropertyKind): PropertyKind {
  const known = new Set(then.options?.map(({ id }) => id));
  const since = (now.options ?? []).flatMap((each) => {
    if (known.has(each.id)) return [];
    const { part = "todo", ...option } = each;
    return [{ ...option, ...(then.type === "status" ? { part } : {}), deleted: true }];
  });
  const options = [...(then.options ?? []), ...since];
  return { ...then, ...(options.length > 0 ? { options } : {}) };
}

/**
 * What a row gets back of a value it once held, for a Property that may be another kind
 * by now; not `whole` when some of it, or all, has no place there.
 */
export function broughtBack(
  then: PropertyKind,
  now: PropertyKind,
  value: StoredValue,
  today: Day,
): { value: StoredValue | null; whole: boolean } {
  const all = converted(then, now, value, today);
  if (all !== undefined) return { value: all, whole: true };
  if (now.type !== "tags" || !Array.isArray(value)) return { value: null, whole: false };
  const some = value.flatMap((id) => converted(then, now, [id], today) ?? []) as string[];
  return { value: some.length > 0 ? some : null, whole: false };
}

/** How many of a Property's values another kind can't hold. */
export interface Fit {
  /** How many there are. */
  values: number;
  misfits: number;
  /** Two of those that don't fit, as they are shown; fewer when no more differ. */
  examples: string[];
}

/** What a Property would lose, before it gets another kind: `held` are its rows' values. */
export function fitOf(
  from: PropertyKind,
  to: PropertyKind,
  held: readonly StoredValue[],
  today: Day,
): Fit {
  const misfits = held.filter((value) => converted(from, to, value, today) === undefined);
  const different = new Set(misfits.map((value) => valueInWords(from, value)));
  return { values: held.length, misfits: misfits.length, examples: [...different].slice(0, 2) };
}

/**
 * What a row holds that gets a value back from before its Property may have become
 * another kind: that, as far as it fits, and for a Task always a status. Nothing says
 * any more which kind it was given for.
 */
export function refitted(
  property: PropertyKind,
  value: StoredValue | null,
  today: Day,
): StoredValue | null {
  if (value === null || property.type === "pages" || property.type === "files") {
    return settled(property, value);
  }
  const known = property.options?.filter(({ id }) => [value].flat().includes(id)) ?? [];
  if (known.length > 0) {
    if (hasOptions(property.type)) {
      return settled(property, shaped(property, value));
    }
    const type = Array.isArray(value) ? "tags" : "choice";
    return converted({ type, options: undeleted(known) }, property, value, today) ?? null;
  }
  if (!hasOptions(property.type)) {
    const fitting = fittingValue(property, value);
    if (fitting !== undefined) return fitting;
  }
  const type = Array.isArray(value) ? "tags" : typeByValue[typeof value as "string"];
  return settled(property, converted({ type }, property, value, today) ?? null);
}
const typeByValue = { string: "text", number: "number", boolean: "checkbox" } as const;

/** A list for Tags alone. */
const shaped = ({ type }: PropertyKind, value: StoredValue): StoredValue | null => {
  if (type === "tags") return [value].flat() as string[];
  return Array.isArray(value) ? (value.length === 1 ? value[0]! : null) : value;
};
