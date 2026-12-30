// A CSV file as a table: its text from its bytes, its lines and cells, and which line
// names the columns. It says where each row stood in the file, so that whoever shows a
// cell that doesn't fit can name its line. What the cells mean is no matter here.

import { csvDelimiters, type CsvDelimiter } from "@loom/contract";
import { isDayLike, isNumberLike } from "./csv-cells.ts";

/** One row of a file. */
export interface CsvLine {
  /** Where it starts in the file, from 1. */
  line: number;
  cells: string[];
}

export interface CsvTable {
  delimiter: CsvDelimiter;
  /** The line that names the columns; null where none does. */
  namesIn: number | null;
  /** What each column is called, all different. */
  names: string[];
  /** The rows under that line, each with a cell for every column. */
  rows: CsvLine[];
  /** What comes first in the file, to pick another line with names from. */
  start: CsvLine[];
}

/** The text of a file, or why it has none, in a sentence. */
export function csvText(bytes: Uint8Array): { text: string } | { trouble: string } {
  const [a, b, c, d] = bytes;
  if (a === 0x50 && b === 0x4b && (c === 3 || c === 5) && (d === 4 || d === 6)) {
    return { trouble: "This is an Excel file or an archive. Save it as CSV first." };
  }
  if (a === 0xd0 && b === 0xcf) return { trouble: "This is an Excel file. Save it as CSV first." };
  const text = decoded(bytes).replace(/^\uFEFF/, "");
  // Nothing that is written has these.
  // oxlint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000e-\u001a\u001c-\u001f]/.test(text.slice(0, 100_000))) {
    return { trouble: "This isn't a CSV file: it holds no text." };
  }
  return text.trim() === "" ? { trouble: "There is nothing in this file." } : { text };
}

function decoded(bytes: Uint8Array): string {
  const as = (encoding: string, fatal = false) =>
    new TextDecoder(encoding, { fatal }).decode(bytes);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return as("utf-16le");
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return as("utf-16be");
  // Without a mark, every other byte of UTF-16 is 0 where the letters are Latin.
  const start = bytes.subarray(0, 1000);
  const zeros = [0, 1].map(
    (odd) => start.filter((byte, at) => byte === 0 && at % 2 === odd).length,
  );
  const most = start.length / 2;
  if (zeros[1]! > most * 0.4 && zeros[0]! < most * 0.1) return as("utf-16le");
  if (zeros[0]! > most * 0.4 && zeros[1]! < most * 0.1) return as("utf-16be");
  try {
    return as("utf-8", true);
  } catch {
    return as("windows-1252");
  }
}

/** Every row, but for empty ones. A cell in quotes may hold the delimiter, quotes and new lines. */
export function csvLines(text: string, delimiter: CsvDelimiter): CsvLine[] {
  const lines: CsvLine[] = [];
  let cells: string[] = [];
  let line = 1;
  let from = 1;
  let at = 0;
  const end = () => {
    if (cells.some((cell) => cell.trim() !== "")) lines.push({ line: from, cells });
    cells = [];
    from = line;
  };
  while (at < text.length) {
    let cell = "";
    const quoted = /^[ \u00a0]*"/.exec(text.slice(at, at + 20));
    if (quoted) {
      at += quoted[0].length;
      for (;;) {
        const close = text.indexOf('"', at);
        const part = text.slice(at, close === -1 ? text.length : close);
        cell += part;
        at += part.length + 1;
        if (close === -1 || text[at] !== '"') break;
        cell += '"';
        at += 1;
      }
      line += cell.match(/\r\n?|\n/g)?.length ?? 0;
    }
    // What is left of it, or all of one without quotes.
    const start = at;
    while (at < text.length && text[at] !== delimiter && text[at] !== "\n" && text[at] !== "\r") {
      at += 1;
    }
    cells.push(cell + text.slice(start, at));
    if (text[at] === delimiter) {
      at += 1;
      // The file ends in an empty cell.
      if (at === text.length) cells.push("");
      continue;
    }
    if (text[at] === "\r" && text[at + 1] === "\n") at += 1;
    at += 1;
    line += 1;
    end();
  }
  end();
  return lines;
}

/** The number that most of these have, and which share of them does. */
function mostly(sizes: readonly number[]): { size: number; share: number } {
  const counts = [...Map.groupBy(sizes, (size) => size)].map(([size, all]) => [size, all.length]);
  const [size, count] = counts.toSorted((a, b) => b[1]! - a[1]! || b[0]! - a[0]!)[0] ?? [0, 0];
  return { size: size!, share: sizes.length === 0 ? 0 : count! / sizes.length };
}

/**
 * What stands between the cells: that by which most lines have as many as each other. In a
 * file with ";" the commas of its numbers can do as well as that, so a comma comes last.
 */
function delimiterOf(text: string): CsvDelimiter {
  const start = text.slice(0, 200_000);
  const found = csvDelimiters.map((delimiter) => {
    const sizes = csvLines(start, delimiter)
      .slice(0, 500)
      .map(({ cells }) => cells.length);
    // One that hardly splits a line doesn't come between its cells.
    const split = sizes.filter((size) => size > 1);
    return { delimiter, share: (mostly(split).share * split.length) / (sizes.length || 1) };
  });
  const best = Math.max(...found.map(({ share }) => share));
  return best === 0 ? "," : found.find(({ share }) => share >= best * 0.9)!.delimiter;
}

const isFilled = (cell: string) => cell.trim() !== "";
const isValue = (cell: string) => isFilled(cell) && (isNumberLike(cell) || isDayLike(cell));

/** Where the table starts: the first row about as full as most, whatever is said above it. */
function startOf(lines: readonly CsvLine[]): number {
  const { size } = mostly(lines.map(({ cells }) => cells.length));
  const at = lines.findIndex(
    ({ cells }) => cells.length >= size && cells.filter(isFilled).length >= size * 0.6,
  );
  return Math.max(0, at);
}

/** Reads a file's text. `asked` is what someone knows better than Loom. */
export function readCsv(
  text: string,
  asked: { delimiter?: CsvDelimiter | undefined; namesIn?: number | null | undefined } = {},
): CsvTable {
  // Excel says its delimiter in a line of its own.
  const said = /^sep=(.)\r?\n/i.exec(text)?.[1] as CsvDelimiter | undefined;
  const isSaid = said !== undefined && csvDelimiters.includes(said);
  const delimiter = asked.delimiter ?? (isSaid ? said : delimiterOf(text));
  const lines = csvLines(text, delimiter).slice(isSaid ? 1 : 0);
  const start = startOf(lines);
  const first = lines[start]?.cells ?? [];
  const found = first.some(isValue) ? null : (lines[start]?.line ?? null);
  const namesIn = asked.namesIn === undefined ? found : asked.namesIn;
  const named = lines.find(({ line }) => line === namesIn);
  const under = named ? lines.slice(lines.indexOf(named) + 1) : lines.slice(start);
  const lastFilled = under.map(({ cells }) => cells.findLastIndex(isFilled) + 1);
  const width = Math.max(named?.cells.findLastIndex(isFilled) ?? 0, 0) + 1;
  const wide = lastFilled.reduce((most, each) => Math.max(most, each), named ? width : 1);
  const taken = new Set<string>();
  const names = Array.from({ length: wide }, (_, index) => {
    const name = named?.cells[index]?.replaceAll(/\s+/g, " ").trim() || `Column ${index + 1}`;
    let free = name;
    for (let count = 2; taken.has(free); count += 1) free = `${name} ${count}`;
    taken.add(free);
    return free;
  });
  return {
    delimiter,
    namesIn: named ? named.line : null,
    names,
    rows: under.map(({ line, cells }) => ({
      line,
      cells: names.map((_, index) => cells[index]?.trim() ?? ""),
    })),
    start: lines.slice(0, Math.max(10, start + 3)),
  };
}

/** What a Database made of a file is called at first. */
export const titleForCsv = (fileName: string): string =>
  fileName
    .replace(/\.[a-z]+$/i, "")
    .replaceAll(/[_\s]+/g, " ")
    .trim();
