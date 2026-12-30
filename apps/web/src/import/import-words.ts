// How a file can be read, in words.

import type { CsvDays, CsvDelimiter, CsvNumbers } from "@loom/contract";
import { t } from "@loom/language";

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
