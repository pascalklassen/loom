// What a link to some lines of a file keeps, so that they are found again once they have
// moved: their words, and where other lines say the same, as many of those around them
// as it takes to tell them apart.

import {
  mostLinesAround,
  mostWordsOfLines,
  type LinkedLines,
  type LinesSaid,
} from "@loom/contract";

/** So many comparisons of two lines at most, or a huge file would hold up everything else. */
const mostComparisons = 20_000_000;

/** The lines of a text. What ends a file ends its last line. */
export function linesOf(text: string): string[] {
  const lines = text.split(/\r\n|\r|\n/);
  if (lines.length > 1 && lines.at(-1) === "") lines.pop();
  return lines;
}

/** What the lines say, as a link keeps it. */
export const wordsOfLines = (text: string): string =>
  text.slice(0, mostWordsOfLines).toWellFormed();

/** The last one may be cut in the middle, of an emoji too: then its start is all there is. */
function saidIn(words: string): { lines: string[]; isCut: boolean } {
  const lines = words.split("\n");
  const isCut = words.length >= mostWordsOfLines;
  if (isCut) lines.push(lines.pop()!.replace(/\uFFFD$/, ""));
  return { lines, isCut };
}

/** The part of a file that is looked through for so many lines, from around where they were. */
export function around(
  lines: readonly string[],
  near: number,
  count: number,
): { skipped: number; lines: readonly string[] } {
  const reach = Math.ceil(mostComparisons / Math.max(count, 1));
  const skipped = Math.max(0, near - reach);
  return { skipped, lines: lines.slice(skipped, near + reach) };
}

const trimmed = (lines: readonly string[]): string[] => lines.map((line) => line.trim());

/** Where lines start, counted from 1, that say these words; `anyIndent`, however far in they stand. */
export function placesOf(
  file: readonly string[],
  words: string,
  near: number,
  { anyIndent }: { anyIndent: boolean },
): number[] {
  const as = (line: string) => (anyIndent ? line.trim() : line);
  const said = saidIn(words);
  const wanted = said.lines.map(as);
  const looked = around(file, near, wanted.length);
  const lines = looked.lines.map(as);
  return lines.flatMap((_, at) =>
    wanted.every((line, index) =>
      said.isCut && index === wanted.length - 1
        ? lines[at + index]?.startsWith(line)
        : lines[at + index] === line,
    )
      ? [looked.skipped + at + 1]
      : [],
  );
}

/**
 * What these lines of a file say, for a link to keep. With the fewest lines right above or
 * below them that no others have there; with none, where nothing near tells them apart.
 */
export function saidByLines(text: string, { from, to }: LinkedLines): LinesSaid {
  const file = linesOf(text);
  const words = wordsOfLines(file.slice(from - 1, to).join("\n"));
  if (words.trim() === "") return words;
  const count = to - from + 1;
  const others = placesOf(file, words, from, { anyIndent: true }).filter((start) => start !== from);
  if (others.length === 0) return words;

  /** The line so far above the first one, or below the last one, of those that start there. */
  const above = (start: number, far: number) => file[start - 1 - far]?.trim();
  const below = (start: number, far: number) => file[start - 2 + count + far]?.trim();
  let [alikeAbove, alikeBelow, alike] = [others, others, others];
  let length = 0;
  for (let far = 1; far <= mostLinesAround; far += 1) {
    const [before, after] = [above(from, far), below(from, far)];
    length += (before?.length ?? 0) + (after?.length ?? 0);
    if ((before ?? after) === undefined || length > mostWordsOfLines) break;
    // Where the file ends no line tells anything: it may go on there one day.
    const isAbove = (start: number) => before === undefined || above(start, far) === before;
    const isBelow = (start: number) => after === undefined || below(start, far) === after;
    alikeAbove = alikeAbove.filter(isAbove);
    alikeBelow = alikeBelow.filter(isBelow);
    alike = alike.filter((start) => isAbove(start) && isBelow(start));
    if (alike.length > 0) continue;
    const linesAbove = trimmed(file.slice(Math.max(0, from - 1 - far), from - 1));
    const linesBelow = trimmed(file.slice(from - 1 + count, from - 1 + count + far));
    if (alikeAbove.length === 0) return { words, above: linesAbove, below: [] };
    if (alikeBelow.length === 0) return { words, above: [], below: linesBelow };
    return { words, above: linesAbove, below: linesBelow };
  }
  return { words, above: [], below: [] };
}
