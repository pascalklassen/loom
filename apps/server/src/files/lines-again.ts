// Where lines of a file are now, found by what they said when they were linked.

import type { LinkedLines, LinesSaid } from "@loom/contract";
import { around, linesOf, placesOf } from "@loom/pages";

export interface LinesAgain {
  lines: LinkedLines;
  /**
   * They aren't there any more as they were, or nothing tells which of several they are:
   * these are the lines near the old place.
   */
  rewritten: boolean;
}

/** Enough of a word that a line with it is hardly there by chance: not a bracket alone. */
const isTelling = (line: string): boolean => /[\p{L}\p{N}].*[\p{L}\p{N}].*[\p{L}\p{N}]/u.test(line);

/**
 * Finds the lines that said this. How far in they stand doesn't count, unless some stand
 * exactly as they did. Where others say the same it takes the lines around them, and
 * without those nobody can tell: the nearest to the old place may be any of them.
 */
export function linesAgain(text: string, old: LinkedLines, said: LinesSaid | null): LinesAgain {
  const now = linesOf(text);
  const count = old.to - old.from + 1;
  const from = (start: number): LinkedLines => {
    const first = Math.min(Math.max(start, 1), now.length);
    return { from: first, to: Math.min(first + count - 1, now.length) };
  };
  const { words, above, below } =
    typeof said === "string" || said === null ? { words: said, above: [], below: [] } : said;
  // Without words, or with none that say anything, there are only the numbers.
  if (words === null || words.trim() === "") {
    return { lines: from(old.from), rewritten: old.to > now.length };
  }

  const stands = (lines: readonly string[], start: number) =>
    lines.every((line, index) => now[start - 1 + index]?.trim() === line);
  const hadOthers = typeof said !== "string";
  // Those that nothing told from others can't be told from them now.
  if (!hadOthers || above.length + below.length > 0) {
    for (const anyIndent of [false, true]) {
      const [start, another] = placesOf(now, words, old.from, { anyIndent }).filter(
        (place) => stands(above, place - above.length) && stands(below, place + count),
      );
      if (another !== undefined) break;
      if (start !== undefined) return { lines: from(start), rewritten: false };
    }
  }

  // Where most of them are left, and of those around them, is where the rest was.
  const saidLines = words.split("\n").map((line) => line.trim());
  const places = new Map<string, number[]>();
  const keep = (lines: readonly string[], first: number) =>
    lines.forEach((line, index) => {
      if (isTelling(line)) places.set(line, [...(places.get(line) ?? []), first + index]);
    });
  keep(above, -above.length);
  keep(saidLines, 0);
  keep(below, count);
  const left = new Map<number, number>();
  const looked = around(now, old.from, saidLines.length);
  looked.lines.forEach((line, at) => {
    for (const index of places.get(line.trim()) ?? []) {
      const start = looked.skipped + at - index + 1;
      left.set(start, (left.get(start) ?? 0) + 1);
    }
  });
  // As arguments of one call they could be too many.
  const most = [...left.values()].reduce((one, other) => Math.max(one, other), 0);
  const [nearest] = [...left]
    .flatMap(([start, lines]) => (lines === most ? [start] : []))
    .toSorted((a, b) => Math.abs(a - old.from) - Math.abs(b - old.from));
  return { lines: from(nearest ?? old.from), rewritten: true };
}
