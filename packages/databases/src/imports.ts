// What an import makes of a file: where each column goes, what has to be asked first, and
// the rows it gives, with what doesn't fit and what is there already. The window shows
// this before anything is made, and Claude's tool answers with it.

import {
  maxCsvColumns,
  maxCsvRows,
  maxOptionName,
  maxOptions,
  maxPageTitle,
  maxPropertyName,
  type CsvDays,
  type CsvImport,
  type CsvNewProperty,
  type CsvNumbers,
  type CsvPicks,
  type CsvTarget,
  type CsvValue,
  type DatabaseSetup,
  type Day,
  type NumberLook,
  type Property,
  type PropertyType,
  type RowValues,
  type StoredValue,
} from "@loom/contract";
import { plainName, sameName } from "@loom/formula";
import { t } from "@loom/language";
import { asLine } from "./conditions.ts";
import {
  dayIn,
  daysIn,
  isCode,
  isDayLike,
  isNumberLike,
  lookOf,
  numbersIn,
  plainNumber,
} from "./csv-cells.ts";
import type { CsvTable } from "./csv.ts";
import { inLook } from "./numbers.ts";
import { hasOptions, optionsOf, settled } from "./options.ts";
import { freeName, isTitleNamed, propertiesOf, titleNameOf } from "./properties.ts";
import { listIn, readValue } from "./values.ts";

type Setup = Pick<DatabaseSetup, "properties" | "titleName">;

/** The types a cell can be read as: what a link leads to no words say, and a Formula is worked out. */
const importable: ReadonlySet<PropertyType> = new Set<PropertyType>([
  "text",
  "number",
  "checkbox",
  "date",
  "web",
  "choice",
  "tags",
  "status",
]);

/** The types a new Property for a column can have, as they are offered. */
export const typesFromCsv: readonly PropertyType[] = [
  "text",
  "number",
  "date",
  "choice",
  "tags",
  "checkbox",
  "web",
];

/** The Properties that a column can go to. */
export const importableIn = (setup: Setup): Property[] =>
  propertiesOf(setup).filter(({ type }) => importable.has(type));

/** By what a file's picks are known again: the names of its columns, however they are written. */
export const csvHeaderKey = (names: readonly string[]): string =>
  JSON.stringify(names.map(plainName));

const columnOf = ({ rows }: CsvTable, index: number): string[] =>
  rows.flatMap(({ cells }) => cells[index] || []);

const yes = /^(?:yes|true|x|ja|wahr|on)$/i;
const no = /^(?:no|false|nein|falsch|off)$/i;

/** What a new Property for a column would be. */
export function newForColumn(table: CsvTable, index: number, setup: Setup): CsvNewProperty {
  const cells = columnOf(table, index);
  const type = typeFor(cells);
  const look = type === "number" ? lookOf(cells) : undefined;
  const plain = table.names[index]!.replaceAll(/[[\]"]/g, "")
    .trim()
    .slice(0, maxPropertyName - 4);
  const name = freeName(plain || `Column ${index + 1}`, setup);
  return { name, type, ...(look ? { look } : {}) };
}

function typeFor(cells: readonly string[]): PropertyType {
  if (cells.length === 0) return "text";
  if (cells.every(isDayLike)) return "date";
  if (cells.every(isNumberLike) && !cells.some(isCode)) return "number";
  if (cells.every((cell) => yes.test(cell) || no.test(cell))) return "checkbox";
  if (cells.every((cell) => /^https?:\/\/\S+$/i.test(cell))) return "web";
  const different = new Set(cells.map(plainName)).size;
  const isShort = cells.every((cell) => cell.length <= 40);
  return isShort && different <= 12 && cells.length >= different * 4 ? "choice" : "text";
}

/**
 * Where each column goes, as far as names and cells say: to the Property that is called
 * the same, and one to the rows' titles. The others go to new Properties where the
 * Database has none yet, or else nowhere.
 */
export function guessedTargets(table: CsvTable, setup: Setup): CsvTarget[] {
  const there = importableIn(setup);
  const called = table.names.findIndex((name) => sameName(name, titleNameOf(setup)));
  const titleAt =
    called === -1 ? table.names.findIndex((name) => isTitleNamed(name, setup)) : called;
  const targets = table.names.map((name, index): CsvTarget => {
    if (index === titleAt) return "title";
    const property = there.find((each) => sameName(each.name, name));
    return property ? { property: property.id } : null;
  });
  if (!targets.includes("title")) {
    const at = titleAmong(table, targets);
    if (at !== -1) targets[at] = "title";
  }
  if (propertiesOf(setup).length > 0) return targets;
  const made: { name: string; id: string; deleted: boolean }[] = [];
  return targets.map((to, index) => {
    if (to !== null) return to;
    const property = newForColumn(table, index, {
      ...setup,
      properties: made as Property[],
    });
    made.push({ name: property.name, id: "", deleted: false });
    return { new: property };
  });
}

/** The column that tells the rows apart best by its words, of those that go nowhere yet. */
function titleAmong(table: CsvTable, targets: readonly CsvTarget[]): number {
  const free = targets.flatMap((to, index) => {
    if (to !== null) return [];
    const cells = columnOf(table, index);
    if (typeFor(cells) !== "text" || cells.length === 0) return [];
    const filled = cells.length / table.rows.length;
    return [{ index, tells: new Set(cells).size / cells.length, filled }];
  });
  const good = free.filter(({ filled }) => filled >= 0.8);
  const best = Math.max(...good.map(({ tells }) => tells));
  return (good.find(({ tells }) => tells >= best * 0.8) ?? free[0])?.index ?? -1;
}

/** Something the file leaves open, with a cell of it as the example. */
export type CsvQuestion = { asks: "numbers"; example: string } | { asks: "days"; example: string };

interface Written {
  numbers: CsvNumbers | undefined;
  days: CsvDays | undefined;
}

/** How the file writes its numbers and days, and what of it only a person knows. */
function writtenIn(
  table: CsvTable,
  { numbers, days }: Pick<CsvPicks, "numbers" | "days">,
  types: readonly (PropertyType | null)[],
): Written & { questions: CsvQuestion[] } {
  // Those that go nowhere say as well how the file writes them.
  const cellsOf = (type: PropertyType, isOne: (cell: string) => boolean, also = false) =>
    types.flatMap((each, index) => {
      if (each === type) return columnOf(table, index);
      const cells = also && each === null ? columnOf(table, index) : [];
      return cells.every(isOne) ? cells : [];
    });
  const inNumbers = numbersIn(cellsOf("number", isNumberLike));
  const inDays = daysIn(cellsOf("date", isDayLike));
  const number = numbers ?? inNumbers.way ?? numbersIn(cellsOf("number", isNumberLike, true)).way;
  const day = days ?? inDays.way ?? daysIn(cellsOf("date", isDayLike, true)).way;
  return {
    numbers: number,
    days: day,
    questions: [
      ...(number === undefined && inNumbers.unsure !== undefined
        ? [{ asks: "numbers" as const, example: inNumbers.unsure }]
        : []),
      ...(day === undefined && inDays.unsure !== undefined
        ? [{ asks: "days" as const, example: inDays.unsure }]
        : []),
    ],
  };
}

/** A cell that its column's Property can't hold. */
export interface CsvMisfit {
  line: number;
  /** Which column, from 0. */
  column: number;
  cell: string;
  /** Why, in a sentence. */
  trouble: string;
}

export interface CsvRow {
  line: number;
  title: string;
  /** By the plan's `columns`. */
  values: (CsvValue | null)[];
}

/** What an import would do. */
export interface CsvPlan {
  /** Where each column of the file goes. */
  targets: readonly CsvTarget[];
  written: Written;
  /** What has to be answered before anything is made: until then the cells it is about don't fit. */
  questions: CsvQuestion[];
  columns: CsvImport["columns"];
  /** What each of them holds, for whoever shows it. */
  shown: (Pick<Property, "name" | "type" | "options" | "decimals"> & {
    look?: NumberLook | undefined;
  })[];
  /** Those to make, in the order of the file. */
  rows: CsvRow[];
  /** How many are there already. */
  there: number;
  misfits: CsvMisfit[];
  /** How many lines are left out as something of them doesn't fit. */
  leftOut: number;
  /** Why it can't be done as it is, in a sentence. */
  trouble: string | null;
}

/** What the Database holds already, as far as the plan compares with it. */
export interface RowsThere {
  title: string;
  values: RowValues;
}

export function csvPlan(
  table: CsvTable,
  picks: CsvPicks,
  { setup, there, today }: { setup: Setup; there: readonly RowsThere[]; today: Day },
): CsvPlan {
  const targets = targetsNow(table, picks.columns, setup);
  const goes = targets.flatMap((to, index) => {
    if (to === null || to === "title") return [];
    const property =
      "new" in to
        ? { ...to.new, options: [] }
        : setup.properties.find(({ id }) => id === to.property)!;
    return [{ index, to, property }];
  });
  const typeAt = new Map(goes.map(({ index, property }) => [index, property.type]));
  const { questions, ...written } = writtenIn(
    table,
    picks,
    table.names.map((_, index) => typeAt.get(index) ?? null),
  );
  const readers = goes.map(({ index, property }) => ({
    index,
    read: readerFor(property, written, today),
  }));
  const titleAt = targets.indexOf("title");
  const misfits: CsvMisfit[] = [];
  let leftOut = 0;
  const all = table.rows.flatMap(({ line, cells }): CsvRow[] => {
    const own: CsvMisfit[] = [];
    const misfit = (column: number, trouble: string) =>
      own.push({ line, column, cell: cells[column]!, trouble });
    let title = asLine(cells[titleAt] ?? "");
    if (title.length > maxPageTitle) {
      misfit(titleAt, t("databases.csv.titleTooLong", { most: inLook(maxPageTitle) }));
      title = "";
    }
    const values = readers.map(({ index, read }) => {
      const found = read(cells[index]!);
      if ("value" in found) return found.value;
      misfit(index, found.trouble);
      return null;
    });
    misfits.push(...own);
    if (own.length > 0 && picks.misfits === "leave-out") {
      leftOut += 1;
      return [];
    }
    return [{ line, title, values }];
  });
  const compared = comparedIn(targets, picks.sameBy);
  const rows = notThere(all, { compared, targets, goes, setup, there });
  return {
    targets,
    written,
    questions,
    columns: goes.map(({ to }) => to),
    shown: goes.map(({ property }) => property),
    rows,
    there: all.length - rows.length,
    misfits,
    leftOut,
    trouble: troubleOf(table, targets, setup),
  };
}

/**
 * What a new Database made of a plain table has in it. Nobody is asked anything: a column that
 * isn't all of one type, or that can be read in two ways, stays the text it is.
 */
export function planForTable(
  { names, rows }: { names: readonly string[]; rows: readonly string[][] },
  today: Day,
): CsvPlan & { titleName: string | undefined } {
  const isUsed = (index: number) => names[index] !== "" || rows.some((row) => row[index] !== "");
  const used = names.flatMap((_, index) => (isUsed(index) ? index : []));
  const taken = new Set<string>();
  const called = used.map((index) => {
    const name = names[index]!.replaceAll(/[[\]"]/g, "").trim() || nameOfColumn(index);
    let free = name;
    for (let count = 2; taken.has(plainName(free)); count += 1) free = `${name} ${count}`;
    taken.add(plainName(free));
    return free;
  });
  const table: CsvTable = {
    delimiter: ",",
    namesIn: 1,
    names: called,
    rows: rows.flatMap((row, index) => {
      const cells = used.map((column) => row[column]!);
      return cells.some((cell) => cell !== "") ? [{ line: index + 2, cells }] : [];
    }),
    start: [],
  };
  const none: Setup = { properties: [] };
  // The first column says what a row is about, but where it only counts or dates them.
  const typeAt = (index: number) => typeFor(columnOf(table, index));
  const isAbout = !["number", "date", "checkbox"].includes(typeAt(0));
  const titleAt = isAbout ? 0 : Math.max(0, titleAmong(table, Array(called.length).fill(null)));
  const titleName = names[used[titleAt] ?? 0] === "" ? undefined : called[titleAt];
  const setup: Setup = { ...none, titleName: titleName?.slice(0, maxPropertyName) };
  const planned = (asText: ReadonlySet<number>) => {
    const columns = called.map((_, index): CsvTarget => {
      if (index === titleAt) return "title";
      const property = newForColumn(table, index, setup);
      return { new: asText.has(index) ? { name: property.name, type: "text" } : property };
    });
    return csvPlan(table, { columns, misfits: "empty" }, { setup, there: [], today });
  };
  const plan = planned(new Set());
  const unfit = new Set(plan.misfits.map(({ column }) => column));
  return { ...(unfit.size > 0 ? planned(unfit) : plan), titleName: setup.titleName };
}

const nameOfColumn = (index: number): string => t("databases.csv.column", { nth: index + 1 });

/** The columns by which a row is there already: those marked, as far as they go somewhere. */
export const comparedIn = (targets: readonly CsvTarget[], sameBy?: readonly number[]): number[] =>
  targets.flatMap((to, index) => (to && (sameBy?.includes(index) ?? true) ? [index] : []));

/** The picks, for a Database as it is by now: a Property that is gone takes no column. */
function targetsNow(
  table: CsvTable,
  picked: CsvPicks["columns"],
  setup: Setup,
): readonly CsvTarget[] {
  if (!picked) return guessedTargets(table, setup);
  const there = new Set(importableIn(setup).map(({ id }) => id));
  return table.names.map((_, index) => {
    const to = picked[index] ?? null;
    return to !== null && to !== "title" && "property" in to && !there.has(to.property) ? null : to;
  });
}

function troubleOf(table: CsvTable, targets: readonly CsvTarget[], setup: Setup): string | null {
  const count = table.rows.length;
  if (count === 0) return t("databases.csv.noRows");
  if (count > maxCsvRows) {
    const [has, most] = [inLook(count), inLook(maxCsvRows)];
    return t("databases.csv.tooManyRows", { has, most });
  }
  if (table.names.length > maxCsvColumns)
    return t("databases.csv.tooManyColumns", { most: maxCsvColumns });
  if (targets.every((to) => to === null)) return t("databases.csv.nowhere");
  const made = targets.flatMap((to) => (to && typeof to === "object" && "new" in to ? to.new : []));
  const isStatus = [...propertiesOf(setup), ...made].filter(({ type }) => type === "status");
  return isStatus.length > 1 ? t("databases.csv.oneStatus") : null;
}

type Read = { value: CsvValue | null } | { trouble: string };
type Holds = Pick<Property, "type" | "options"> & { look?: NumberLook | undefined };

/** Reads a column's cells. The same one again needs no second look. */
function readerFor(property: Holds, written: Written, today: Day): (cell: string) => Read {
  const known = new Map<string, Read>();
  const read = hasOptions(property.type)
    ? readerOfNames(property)
    : (cell: string) => readCell(property, cell, written, today);
  return (cell) => {
    if (cell === "") return { value: null };
    const found = known.get(cell) ?? read(cell);
    known.set(cell, found);
    return found;
  };
}

function readCell(property: Holds, cell: string, { numbers, days }: Written, today: Day): Read {
  switch (property.type) {
    case "number": {
      const plain = plainNumber(cell, numbers);
      return plain === null
        ? { trouble: t("databases.trouble.notANumber") }
        : (readValue(property, plain, today) as Read);
    }
    case "date": {
      const day = dayIn(cell, days, today);
      return day === null ? { trouble: t("databases.trouble.notADay") } : { value: day };
    }
    case "checkbox":
      if (yes.test(cell)) return { value: true };
      return no.test(cell) ? { value: null } : (readValue(property, cell, today) as Read);
    default:
      return readValue(property, cell, today) as Read;
  }
}

/** Of a Choice, Tags or a Status: by name. One that isn't there is made, but no status. */
function readerOfNames({ type, options }: Holds): (cell: string) => Read {
  const names = new Map(optionsOf({ options }).map(({ name }) => [plainName(name), name]));
  /** The name as it is written there, or where it came first. */
  const named = (words: string): string | { trouble: string } => {
    const name = asLine(words);
    const there = names.get(plainName(name));
    if (there !== undefined) return there;
    if (type === "status") return { trouble: t("databases.trouble.noSuchStatus") };
    if (name.length > maxOptionName) {
      return { trouble: t("databases.csv.valueTooLong", { most: maxOptionName }) };
    }
    if (names.size >= maxOptions)
      return { trouble: t("databases.csv.tooManyValues", { most: maxOptions }) };
    names.set(plainName(name), name);
    return name;
  };
  return (cell) => {
    if (type !== "tags" || names.has(plainName(cell))) {
      const name = named(cell);
      return typeof name === "object" ? name : { value: type === "tags" ? [name] : name };
    }
    const each = cell
      .split(cell.includes(";") ? ";" : ",")
      .flatMap((part) => (asLine(part) === "" ? [] : [named(part)]));
    const trouble = each.find((name) => typeof name === "object");
    return trouble ?? { value: [...new Set(each as string[])] };
  };
}

/**
 * The rows without those that are there already. Two lines that say the same are two rows,
 * so of three only one is new where two are there.
 */
function notThere(
  rows: readonly CsvRow[],
  {
    compared,
    targets,
    goes,
    setup,
    there,
  }: {
    compared: readonly number[];
    targets: readonly CsvTarget[];
    goes: readonly { index: number; to: CsvImport["columns"][number] }[];
    setup: Setup;
    there: readonly RowsThere[];
  },
): CsvRow[] {
  if (compared.length === 0) return [...rows];
  const byTitle = compared.some((index) => targets[index] === "title");
  const marked = goes.flatMap(({ index, to }, at) => {
    if (!compared.includes(index)) return [];
    const property =
      "new" in to ? undefined : setup.properties.find(({ id }) => id === to.property)!;
    return [{ at, property }];
  });
  const counts = new Map<string, number>();
  for (const { title, values } of there) {
    const key = JSON.stringify([
      byTitle && asLine(title),
      ...marked.map(({ property }) => (property ? heldKey(property, values[property.id]) : null)),
    ]);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return rows.filter(({ title, values }) => {
    const key = JSON.stringify([
      byTitle && title,
      ...marked.map(({ at, property }) => valueKey(property, values[at]!)),
    ]);
    const left = counts.get(key) ?? 0;
    if (left > 0) counts.set(key, left - 1);
    return left === 0;
  });
}

const nameKey = (names: readonly string[]) => names.map(plainName).toSorted();

/** A value to be made, as `heldKey` gives one that is there. */
function valueKey(property: Property | undefined, value: CsvValue | null): unknown {
  if (property?.type === "status" && value === null) return heldKey(property, undefined);
  if (!property || !hasOptions(property.type)) return value;
  return value === null ? null : nameKey([value].flat().map(String));
}

function heldKey(property: Property, held: StoredValue | undefined): unknown {
  // A Task always has a status, also where the file says none.
  const value = property.type === "status" ? settled(property, held ?? null) : (held ?? null);
  if (!hasOptions(property.type)) return value;
  if (value === null) return null;
  const ids = typeof value === "string" ? [value] : listIn(value);
  const names = optionsOf(property).flatMap(({ id, name }) => (ids.includes(id) ? name : []));
  return names.length > 0 ? nameKey(names) : null;
}

/** What is sent to make them. */
export const csvImportOf = ({ columns, rows }: CsvPlan): CsvImport => ({
  columns,
  rows: rows.map(({ title, values }) => ({ title, values })),
});
