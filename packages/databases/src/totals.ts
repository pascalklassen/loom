// What a View works out over many rows: how many there are, the sum of a Number, the
// earliest of a Date, the words a Text holds. A table shows it under its columns, for all rows and for each group.
// What can't be worked out for one row can't be for all of them, and says which row it was.

import {
  titleColumn,
  type DatabaseSetup,
  type Day,
  type Property,
  type PropertyType,
  type RowValues,
  type StoredValue,
  type TotalKind,
  type View,
  type ViewTotal,
} from "@loom/contract";
import { t } from "@loom/language";
import { beginOf, endOf } from "./dates.ts";
import type { Failure, Gives } from "./formulas.ts";
import { inLook } from "./numbers.ts";
import { hasOptions, heldValue, optionOf, optionsOf } from "./options.ts";
import { isReckoned } from "./properties.ts";
import { shownType, valueInWords } from "./values.ts";

/** What can be worked out over the values of each type, the usual one first. */
export const totalsFor: Record<PropertyType, readonly TotalKind[]> = {
  number: ["sum", "average", "smallest", "largest", "filled", "empty"],
  date: ["earliest", "latest", "filled", "empty"],
  checkbox: ["ticked"],
  text: ["filled", "empty", "values"],
  web: ["filled", "empty"],
  choice: ["filled", "empty", "values"],
  tags: ["filled", "empty", "values"],
  pages: ["filled", "empty"],
  files: ["filled", "empty"],
  // A Task always has one, so none are empty.
  status: ["values"],
  // One that works has those of what it gives (`shownType`).
  formula: [],
  // It holds nothing.
  button: [],
  // Every row has one, and what they add up to says nothing.
  id: [],
  // Asked as the Date they are shown as.
  created: [],
  edited: [],
};

/** Of the rows themselves, under their titles. */
export const totalsOfRows: readonly TotalKind[] = ["count"];

export const totalKindName = (kind: TotalKind): string => t(`databases.totals.${kind}`);

type Properties = Pick<DatabaseSetup, "properties">;

/** The totals of a column, by its Property; of the titles without one. */
export const totalsOfColumn = (property?: Pick<Property, "type"> & Gives): readonly TotalKind[] =>
  property ? totalsFor[shownType(property)] : totalsOfRows;

/**
 * The one a column gets before anyone picks another. A figure stands by itself, so that of a
 * Text is what it says, where under a table it is how many say something.
 */
export function usualTotal(
  property: (Pick<Property, "type"> & Gives) | undefined,
  { layout }: Pick<View, "layout">,
): TotalKind | undefined {
  const kinds = totalsOfColumn(property);
  return layout === "figures" && kinds.includes("values") ? "values" : kinds[0];
}

/** A total of a View that counts: of a Property that is there and has it. */
export interface CountingTotal {
  /** Null for the rows themselves. */
  property: Property | null;
  total: TotalKind;
  /** What the person calls it. */
  label?: string | undefined;
}

/** Those that count, in the View's order; what names something deleted, or of another type now, is skipped. */
export function totalsIn(
  { properties }: Properties,
  { totals }: Pick<View, "totals">,
): CountingTotal[] {
  return totals.flatMap(({ property: id, ...asked }): CountingTotal[] => {
    if (id === titleColumn) {
      return totalsOfRows.includes(asked.total) ? [{ property: null, ...asked }] : [];
    }
    const property = properties.find((each) => each.id === id);
    return property && !property.deleted && totalsOfColumn(property).includes(asked.total)
      ? [{ property, ...asked }]
      : [];
  });
}

/** The values of a Text, a Choice, Tags or a Status that the rows hold, each once. */
type EachOnce = string[];

/** What came out: a number, a day that may have a time, each value once, null for nothing to work it out from, or why there is none. */
export type Total = CountingTotal &
  ({ value: number | Day | EachOnce | null } | { failure: Failure; row: string | null });

export interface OverRows {
  valuesOf: (rowId: string) => RowValues;
  failureOf: (rowId: string, propertyId: string) => Failure | undefined;
}

export function workTotal(
  rows: readonly { id: string }[],
  counting: CountingTotal,
  { valuesOf, failureOf }: OverRows,
): Total {
  const { property, total } = counting;
  if (!property) return { ...counting, value: rows.length };
  const values = [];
  for (const { id } of rows) {
    const failure = isReckoned(property) ? failureOf(id, property.id) : undefined;
    // What waits does so for every row.
    if (failure) return { ...counting, failure, row: failure.waits ? null : id };
    const held = heldValue(property, valuesOf(id)[property.id] ?? null);
    if (held !== null) values.push(held);
  }
  if (total === "values") return { ...counting, value: eachOnce(property, values) };
  return { ...counting, value: worked[total](values, rows.length) };
}

/** In the person's order where they have one, else as the rows come. Null for none. */
function eachOnce(property: Property, values: readonly StoredValue[]): EachOnce | null {
  const held = new Set(values.flat().map(String));
  if (held.size === 0) return null;
  return hasOptions(property.type)
    ? optionsOf(property).flatMap(({ id }) => (held.has(id) ? [id] : []))
    : [...held];
}

/**
 * The rows a total is made of, which someone wants to see who asks where it comes from: of a
 * sum those that have a value, of the largest the one that has it, and of one that can't be
 * worked out the row it can't be for.
 */
export function rowsBehind<Row extends { id: string }>(
  rows: readonly Row[],
  came: Total,
  valuesOf: OverRows["valuesOf"],
): Row[] {
  if ("failure" in came) return rows.filter(({ id }) => id === came.row);
  const { property, total, value } = came;
  if (!property) return [...rows];
  const isBehind = behind[total] ?? ((held) => held !== null);
  return rows.filter(({ id }) =>
    isBehind(heldValue(property, valuesOf(id)[property.id] ?? null), value),
  );
}
const isIt = (held: unknown, value: unknown) => held !== null && held === value;
const behind: Partial<Record<TotalKind, (held: unknown, value: unknown) => boolean>> = {
  empty: (held) => held === null,
  ticked: (held) => held === true,
  smallest: isIt,
  largest: isIt,
  earliest: (held, value) => typeof held === "string" && beginOf(held) === value,
  latest: (held, value) => typeof held === "string" && endOf(held) === value,
};

const numbers = (values: readonly unknown[]) =>
  values.filter((value): value is number => typeof value === "number");
const moments = (values: readonly unknown[], part: (value: string) => string) =>
  values.flatMap((value) => (typeof value === "string" ? part(value) : [])).toSorted();

/** Without the noise that adding up decimals leaves: 0.1 + 0.2 is 0.3. */
const clean = (value: number, digits = 15) => Number(value.toPrecision(digits)) + 0;
const added = (all: readonly number[]) => clean(all.reduce((sum, each) => sum + each, 0));
const furthest = (all: readonly number[], pick: (...two: number[]) => number) =>
  all.length === 0 ? null : all.reduce((a, b) => pick(a, b));

const worked: Record<
  Exclude<TotalKind, "values">,
  (values: readonly unknown[], of: number) => number | Day | null
> = {
  count: (_, of) => of,
  filled: (values) => values.length,
  empty: (values, of) => of - values.length,
  sum: (values) => added(numbers(values)),
  average: (values) => {
    const all = numbers(values);
    return all.length === 0 ? null : clean(added(all) / all.length);
  },
  smallest: (values) => furthest(numbers(values), Math.min),
  largest: (values) => furthest(numbers(values), Math.max),
  earliest: (values) => moments(values, beginOf)[0] ?? null,
  latest: (values) => moments(values, endOf).at(-1) ?? null,
  ticked: (values) => values.filter((value) => value === true).length,
};

/** Whether it is one of the Property's own values, and looks like one; else it counts rows. */
export const looksLikeValues = (total: TotalKind): boolean => looks.has(total);
const looks: ReadonlySet<TotalKind> = new Set([
  "sum",
  "average",
  "smallest",
  "largest",
  "earliest",
  "latest",
  "values",
]);

/** An average has more digits than anyone gave: two decimals will do where its Property shows all. */
const averageDecimals = 2;

/** How many values stand in one total, so that a column of texts is no page of words. */
const mostValues = 5;

/** "31,50 €", "12", "5 Jan", "Small, Large"; "" where there was nothing to work it out from, Excel's code where it failed. */
export function totalInWords(came: Total, today?: Day): string {
  if ("failure" in came) return came.failure.error;
  const { property, total, value } = came;
  if (value === null) return "";
  if (property && Array.isArray(value)) {
    const words = value.slice(0, mostValues).map((one) => wordsOfOne(property, one));
    const more = value.length - words.length;
    const named = words.join(", ");
    return more > 0 ? t("databases.valuesAndMore", { values: named, more: inLook(more) }) : named;
  }
  if (!property || !looksLikeValues(total)) return inLook(Number(value));
  if (total !== "average" || property.decimals !== undefined || typeof value !== "number") {
    return valueInWords(property, value, { today });
  }
  const shift = 10 ** (averageDecimals + (property.look === "percent" ? 2 : 0));
  return valueInWords(property, Math.round(value * shift) / shift, { today });
}

const wordsOfOne = (property: Property, value: string) =>
  hasOptions(property.type) ? (optionOf(property, value)?.name ?? "") : value;

/** What a total is called where no column stands over it: as the person has it, else "Hours", "Average Hours", "Count". */
export function totalName({ property, total, label }: CountingTotal): string {
  if (label !== undefined) return label;
  if (!property) return totalKindName(total);
  if (["sum", "ticked", "values"].includes(total)) return property.name;
  return total === "filled" || total === "empty"
    ? t(total === "filled" ? "databases.totalFilled" : "databases.totalEmpty", {
        property: property.name,
      })
    : t("databases.totalNamed", { total: totalKindName(total), property: property.name });
}

/** The same where it stands by itself, as a figure: the count of the rows is so many "Rows". */
export const figureName = (total: CountingTotal): string =>
  total.property ? totalName(total) : (total.label ?? t("databases.rowsFigure"));

/**
 * A View's totals with that of one column changed; null takes it away. What it is called
 * stays when it is worked out in another way, and null for that gives it Loom's name.
 */
export function withTotal(
  totals: readonly ViewTotal[],
  column: string,
  to: { total?: TotalKind | null | undefined; label?: string | null | undefined },
): ViewTotal[] {
  const at = totals.findIndex(({ property }) => property === column);
  const was = totals[at];
  const total = to.total === undefined ? was?.total : to.total;
  if (total === null) return totals.filter((_, index) => index !== at);
  // Another device may have taken away the one that is to be called something.
  if (total === undefined) return [...totals];
  const label = to.label === undefined ? was?.label : (to.label ?? undefined);
  const changed = { property: column, total, ...(label === undefined ? {} : { label }) };
  return was ? totals.with(at, changed) : [...totals, changed];
}
