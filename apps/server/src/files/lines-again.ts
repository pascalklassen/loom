// Where lines of a file are now, found by what they said when they were linked.

import { mostWordsOfLines, type LinkedLines } from "@loom/contract";

/** So many comparisons of two lines at most, or a huge file would hold up everything else. */
const mostComparisons = 20_000_000;

export interface LinesAgain {
  lines: LinkedLines;
  /** They aren't there any more as they were: these are the lines near the old place. */
  rewritten: boolean;
}

const linesOf = (text: string): string[] => text.split(/\r\n|\r|\n/);

/** Enough of a word that a line with it is hardly there by chance: not a bracket alone. */
const isTelling = (line: string): boolean => /[\p{L}\p{N}].*[\p{L}\p{N}].*[\p{L}\p{N}]/u.test(line);

/**
 * Finds the lines that said `words`, the nearest to where they were. How far in they
 * stand doesn't count, unless some stand exactly as they did.
 */
export function linesAgain(text: string, old: LinkedLines, words: string | null): LinesAgain {
  const now = linesOf(text);
  // What ends a file ends its last line.
  if (now.length > 1 && now.at(-1) === "") now.pop();
  const count = old.to - old.from + 1;
  const from = (start: number): LinkedLines => {
    const first = Math.min(Math.max(start, 1), now.length);
    return { from: first, to: Math.min(first + count - 1, now.length) };
  };
  const said = words === null ? [] : linesOf(words);
  // The last one may be cut in the middle, of an emoji too: then its start is all there is.
  const isCut = words !== null && words.length >= mostWordsOfLines;
  if (isCut) said.push(said.pop()!.replace(/\uFFFD$/, ""));
  // Without words, or with none that say anything, there are only the numbers.
  if (!said.some((line) => line.trim() !== "")) {
    return { lines: from(old.from), rewritten: old.to > now.length };
  }

  const reach = Math.ceil(mostComparisons / said.length);
  /** How many lines come before those looked through. */
  const skipped = Math.max(0, old.from - reach);
  const around = now.slice(skipped, old.from + reach);
  const nearest = (starts: number[]): number | undefined =>
    starts.toSorted((a, b) => Math.abs(a - old.from) - Math.abs(b - old.from))[0];
  const trimmed = around.map((line) => line.trim());
  const saidTrimmed = said.map((line) => line.trim());
  for (const [lines, wanted] of [
    [around, said],
    [trimmed, saidTrimmed],
  ] as const) {
    const starts = lines.flatMap((_, at) =>
      wanted.every((line, index) =>
        isCut && index === wanted.length - 1
          ? lines[at + index]?.startsWith(line)
          : lines[at + index] === line,
      )
        ? [skipped + at + 1]
        : [],
    );
    const start = nearest(starts);
    if (start !== undefined) return { lines: from(start), rewritten: false };
  }

  // Where most of them are left is where the rest was.
  const places = new Map<string, number[]>();
  saidTrimmed.forEach((line, index) => {
    if (isTelling(line)) places.set(line, [...(places.get(line) ?? []), index]);
  });
  const left = new Map<number, number>();
  trimmed.forEach((line, at) => {
    for (const index of places.get(line) ?? []) {
      const start = skipped + at - index + 1;
      left.set(start, (left.get(start) ?? 0) + 1);
    }
  });
  // As arguments of one call they could be too many.
  const most = [...left.values()].reduce((one, other) => Math.max(one, other), 0);
  const starts = [...left].flatMap(([start, lines]) => (lines === most ? [start] : []));
  return { lines: from(nearest(starts) ?? old.from), rewritten: true };
}

/** What these lines of a text say. */
export const wordsAt = (text: string, { from, to }: LinkedLines): string =>
  linesOf(text)
    .slice(from - 1, to)
    .join("\n");
