// How a file can be read, and what is in it, in words.

import type { CsvDays, CsvDelimiter, CsvNumbers } from "@loom/contract";
import { listed, t } from "@loom/language";

/** So many names stand in a list. */
const namedAtMost = 3;

/** "“Beds”, “Paths” and 4 more" */
export function fewOf(names: readonly string[]): string {
  const named = names.slice(0, names.length > namedAtMost + 1 ? namedAtMost : undefined);
  const others = names.length - named.length;
  const words: string[] = named.map((title) => t("common.quoted", { title }));
  if (others > 0) words.push(t("imports.others", { count: others }));
  return listed(words);
}

const delimiters = {
  ",": "comma",
  ";": "semicolon",
  "\t": "tab",
  "|": "line",
} as const satisfies Record<CsvDelimiter, string>;
export const delimiterName = (delimiter: CsvDelimiter): string =>
  t(`imports.delimiters.${delimiters[delimiter]}`);
export const numberExamples: Record<CsvNumbers, string> = {
  comma: "1.234,56",
  point: "1,234.56",
};
export const dayExamples: Record<CsvDays, string> = {
  day: "31/12/2026",
  month: "12/31/2026",
};
