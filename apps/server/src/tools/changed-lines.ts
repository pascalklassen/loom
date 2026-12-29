// What differs between two texts, by lines and kept short, for an agent to read.

import { align, gapsOf } from "@loom/pages";

/** The most characters in all. An agent reads the Page itself for more. */
const longest = 6000;
/** The most of one line, which in Markdown is a whole paragraph. */
const longestLine = 600;
/** What a long line keeps on each side of the words that differ. */
const around = 120;

/**
 * The lines that went, with a "-", and those that came, with a "+", each stretch with
 * the line before it and the one after. "…" stands for what is the same and left out.
 */
export function changedLines(before: string, after: string): { lines: string[]; isAll: boolean } {
  const [old, now] = [before.split("\n"), after.split("\n")];
  const gaps = gapsOf(
    align(old, now, (one, other) => one === other),
    [old.length, now.length],
  );
  const lines: string[] = [];
  let isAll = true;
  let length = 0;
  for (const [index, { a, b }] of gaps.entries()) {
    const [went, came] = differing(old.slice(...a), now.slice(...b));
    const changed = [
      ...went.map((line) => `- ${cut(line)}`),
      ...came.map((line) => `+ ${cut(line)}`),
    ];
    const above = now.slice(gaps[index - 1]?.b[1] ?? 0, b[0]);
    for (const line of [...leftBetween(above, index > 0, true), ...changed]) {
      length += line.length + 1;
      if (length > longest) return { lines, isAll: false };
      lines.push(line);
    }
    isAll &&= [...went, ...came].every((line) => line.length <= longestLine);
  }
  const end = now.slice(gaps.at(-1)?.b[1] ?? 0);
  return { lines: [...lines, ...leftBetween(end, true, false)], isAll };
}

/** Of lines that are the same, the one next to what is different, on each side that has any. */
function leftBetween(same: readonly string[], isAfter: boolean, isBefore: boolean): string[] {
  const lines = same.filter(hasWords).map((line) => cut(`  ${line}`));
  const [first, last] = [isAfter ? lines.slice(0, 1) : [], isBefore ? lines.slice(-1) : []];
  if (lines.length === 1) return lines;
  return lines.length > first.length + last.length ? [...first, "…", ...last] : [...first, ...last];
}

/** The lines of one stretch, a long one only around the words that differ from the one in its place. */
function differing(went: readonly string[], came: readonly string[]): [string[], string[]] {
  // An empty line between two paragraphs says nothing by itself.
  const isEmpty = ![...went, ...came].some(hasWords);
  const [old, now] = [went, came].map((lines) => (isEmpty ? [...lines] : lines.filter(hasWords)));
  for (let at = 0; at < Math.min(old!.length, now!.length); at += 1) {
    [old![at], now![at]] = aroundDifference(old![at]!, now![at]!);
  }
  return [old!, now!];
}

function aroundDifference(old: string, now: string): [string, string] {
  if (Math.max(old.length, now.length) <= longestLine) return [old, now];
  const shorter = Math.min(old.length, now.length);
  let start = 0;
  while (start < shorter && old[start] === now[start]) start += 1;
  let end = 0;
  while (end < shorter - start && old.at(-1 - end) === now.at(-1 - end)) end += 1;
  const [from, left] = [Math.max(0, start - around), Math.max(0, end - around)];
  const part = (line: string) =>
    `${from > 0 ? "…" : ""}${line.slice(from, line.length - left)}${left > 0 ? "…" : ""}`;
  return [part(old), part(now)];
}

const hasWords = (line: string): boolean => line.trim() !== "";
const cut = (line: string): string =>
  line.length > longestLine ? `${line.slice(0, longestLine)}…` : line;
