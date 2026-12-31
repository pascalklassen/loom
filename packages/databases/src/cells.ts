// Cells of a table that stand together: as text for other programs and back, and what
// each cell gets that others are pasted into or that is filled from its neighbour. A cell
// takes what it can hold and stays as it was otherwise; what didn't fit is told.

import {
  maxOptionName,
  maxOptions,
  maxPageTitle,
  titleColumn,
  type Day,
  type Property,
  type PropertyKind,
  type StoredValue,
} from "@loom/contract";
import { sameName } from "@loom/formula";
import { converted } from "./another-type.ts";
import { asLine, sameValue } from "./conditions.ts";
import { isSettable } from "./buttons.ts";
import { keepingReminder, withoutReminder } from "./dates.ts";
import { hasOptions, optionNamed, optionsOf } from "./options.ts";
import { listIn, readTyped, shownType, valueInWords } from "./values.ts";
import type { GivenValues } from "./views.ts";

/** What the values of a copied column go by; a Formula's by what it gives. */
export type CopiedColumn = Pick<PropertyKind, "type" | "options" | "look" | "decimals">;

/** Cells as they were copied in Loom: what each holds, and that in words. */
export interface CopiedCells {
  columns: CopiedColumn[];
  rows: { value: StoredValue | null; words: string }[][];
}

/** The same out of another program: words alone. */
export type CellWords = string[][];

/** Copies these cells. The titles are a column too, `askedTitle`, whose values are texts. */
export function copiedCells(
  columns: readonly Property[],
  rowIds: readonly string[],
  {
    valueOf,
    titleOf,
  }: {
    valueOf: (rowId: string, property: Property) => StoredValue | null;
    /** What a linked Page is called. */
    titleOf: (pageId: string) => string;
  },
): CopiedCells {
  return {
    columns: columns.map((property) => ({
      type: shownType(property),
      ...(property.options ? { options: property.options } : {}),
      ...(property.look ? { look: property.look } : {}),
      ...(property.decimals === undefined ? {} : { decimals: property.decimals }),
    })),
    rows: rowIds.map((rowId) =>
      columns.map((property) => {
        const value = valueOf(rowId, property);
        return { value, words: cellInWords(property, value, titleOf) };
      }),
    ),
  };
}

/** All of a value, for where Loom's own look of it is gone: an address whole, a day with its year. */
function cellInWords(
  property: Property,
  value: StoredValue | null,
  titleOf: (pageId: string) => string,
): string {
  if (value === null) return "";
  const type = shownType(property);
  if (type === "web") return String(value);
  const kept = type === "date" ? withoutReminder(String(value)) : value;
  return valueInWords(property, kept, { whole: true, titleOf });
}

/** As spreadsheets write cells on the clipboard: a tab between two, a line for each row. */
export const cellsAsText = (rows: CellWords): string =>
  rows
    .map((cells) =>
      cells
        .map((cell) => (/[\t\n\r]|^"/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell))
        .join("\t"),
    )
    .join("\n");

/** And read again. A quote that doesn't go around a whole cell is one of its signs. */
export function cellsFromText(text: string): CellWords {
  const rows: CellWords = [[]];
  const cell = /"((?:[^"]|"")*)"(?=[\t\r\n]|$)|[^\t\r\n]*/y;
  let at = 0;
  for (;;) {
    cell.lastIndex = at;
    const [all, quoted] = cell.exec(text)!;
    rows.at(-1)!.push(quoted === undefined ? all : quoted.replaceAll('""', '"'));
    at += all.length;
    if (at >= text.length) break;
    if (text[at] !== "\t") {
      if (text.startsWith("\r\n", at)) at += 1;
      // The last line has an end too.
      if (at + 1 >= text.length) break;
      rows.push([]);
    }
    at += 1;
  }
  return rows;
}

/** Where cells go. */
export interface CellsTarget {
  /** From the first column on, all there are, also those that can't be filled in. */
  columns: readonly Property[];
  /** From the first row on, all there are. */
  rowIds: readonly string[];
  /** How many of each are picked: what is given is repeated where it fits in them evenly. */
  picked: { columns: number; rows: number };
}

export interface GivenCells {
  /** What rows get that are there, each only what is another now. */
  rows: { page: string; title?: string; values: GivenValues }[];
  /** Rows for what goes on under the last one. */
  added: { title: string; values: GivenValues }[];
  /** Values that a Choice or Tags lack: a cell that gets one has its name in place of an id. */
  options: { propertyId: string; name: string }[];
  /** How many cells of rows that are there are another now. */
  cells: number;
  /** The cells that stay as they were, with what they would have got. */
  misfits: { property: Property; words: string }[];
  /** How many cells had no place. */
  outside: number;
}

interface Around {
  today: Day;
  /** What a cell holds now. */
  valueOf: (rowId: string, property: Property) => StoredValue | null;
  /** Whether a row can link to these Pages, as far as they are new to it. */
  mayLink: (property: Property, pageIds: readonly string[]) => boolean;
  /** Whether a row can have another title: a locked one keeps its own. */
  mayRename: (rowId: string) => boolean;
  /** Whether rows are made for what goes on under the last one. */
  addsRows: boolean;
  /** How many rows one act changes. */
  mostRows: number;
}

/** What each cell gets that these are pasted into. */
export function givenCells(
  source: CopiedCells | CellWords,
  { columns, rowIds, picked }: CellsTarget,
  { today, valueOf, mayLink, mayRename, addsRows, mostRows }: Around,
): GivenCells {
  const given = Array.isArray(source) ? source : source.rows;
  const from = Array.isArray(source) ? undefined : source.columns;
  const wide = Math.max(...given.map((cells) => cells.length));
  const width = repeated(wide, picked.columns);
  const height = repeated(given.length, picked.rows);
  const found: GivenCells = {
    rows: [],
    added: [],
    options: [],
    cells: 0,
    misfits: [],
    outside: 0,
  };

  /** The name of a new value, as it was first written, or undefined where there can't be one. */
  const added = (property: Property, name: string): string | undefined => {
    const its = found.options.filter(({ propertyId }) => propertyId === property.id);
    const there = its.find((each) => sameName(each.name, name));
    if (there) return there.name;
    if (name.length > maxOptionName) return undefined;
    if (optionsOf(property).length + its.length >= maxOptions) return undefined;
    found.options.push({ propertyId: property.id, name });
    return name;
  };
  const picks = (property: Property, words: string): StoredValue | null | undefined => {
    const whole = asLine(words);
    if (whole === "") return null;
    const isOne = property.type !== "tags" || optionNamed(property, whole) !== undefined;
    const names = isOne ? [whole] : whole.split(",").flatMap((name) => asLine(name) || []);
    const ids = names.map((name) => optionNamed(property, name)?.id ?? added(property, name));
    if (ids.length === 0 || ids.includes(undefined)) return undefined;
    return property.type === "tags" ? [...new Set(ids as string[])] : ids[0];
  };
  /** Undefined for what this cell can't hold. */
  const read = (
    cell: CopiedCells["rows"][number][number] | string,
    kind: CopiedColumn | undefined,
    to: Property,
    held: StoredValue | null,
  ): StoredValue | null | undefined => {
    if (typeof cell !== "string" && kind) {
      const isAlike = kind.type === to.type || (hasOptions(kind.type) && hasOptions(to.type));
      const value = isAlike ? converted(kind, to, cell.value, today) : undefined;
      if (value !== undefined) {
        const links = to.type === "pages" ? listIn(value) : [];
        const others = links.filter((id) => !listIn(held).includes(id));
        return others.length === 0 || mayLink(to, others) ? value : undefined;
      }
    }
    const words = typeof cell === "string" ? cell : cell.words;
    if (to.type === "choice" || to.type === "tags") return picks(to, words);
    const typed = readTyped(to, words, today);
    if ("trouble" in typed) return undefined;
    if (to.id === titleColumn && String(typed.value ?? "").length > maxPageTitle) return undefined;
    return to.type === "date" && typeof typed.value === "string"
      ? keepingReminder(typed.value, held ?? undefined)
      : typed.value;
  };

  for (let row = 0; row < height; row += 1) {
    const cells = given[row % given.length]!;
    const page = rowIds[row];
    const values: GivenValues = {};
    let title: string | undefined;
    const isIn = row < mostRows && (page !== undefined || addsRows);
    for (let column = 0; column < width; column += 1) {
      const cell = cells[column % wide];
      if (cell === undefined) continue;
      const words = typeof cell === "string" ? cell : cell.words;
      const property = columns[column];
      if (!property || !isIn) {
        if (words.trim() !== "") found.outside += 1;
        continue;
      }
      const held = page === undefined ? null : valueOf(page, property);
      const value = isSettable(property)
        ? read(cell, from?.[column % wide], property, held)
        : undefined;
      if (value === undefined) {
        if (words.trim() !== "") found.misfits.push({ property, words: asLine(words) });
        continue;
      }
      // A status is never empty.
      if (value === null && property.type === "status") continue;
      if (value === null ? held === null : held !== null && sameValue(value, held)) continue;
      if (property.id !== titleColumn) values[property.id] = value;
      else if (page === undefined || mayRename(page)) title = String(value ?? "");
      else {
        found.misfits.push({ property, words: asLine(words) });
        continue;
      }
      if (page !== undefined) found.cells += 1;
    }
    const isGiven = title !== undefined || Object.keys(values).length > 0;
    if (page === undefined) {
      if (isIn) found.added.push({ title: title ?? "", values });
    } else if (isGiven) {
      found.rows.push({ page, ...(title === undefined ? {} : { title }), values });
    }
  }
  const isEmpty = ({ title, values }: GivenCells["added"][number]) =>
    title === "" && Object.keys(values).length === 0;
  found.added.splice(found.added.findLastIndex((each) => !isEmpty(each)) + 1);
  return found;
}

/** How many there are of so many: over all that are picked where they fit in evenly, else once. */
const repeated = (given: number, picked: number) => (picked % given === 0 ? picked : given);

/** What empties these cells: titles stay, and so does a status, which is never empty. */
export function emptiedCells(
  columns: readonly Property[],
  rowIds: readonly string[],
  valueOf: Around["valueOf"],
): GivenCells["rows"] {
  const goes = columns.filter(
    (property) => isSettable(property) && property.id !== titleColumn && property.type !== "status",
  );
  return rowIds.flatMap((page) => {
    const held = goes.filter((property) => (valueOf(page, property) ?? false) !== false);
    if (held.length === 0) return [];
    return { page, values: Object.fromEntries(held.map(({ id }) => [id, null])) };
  });
}
