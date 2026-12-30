// How a file can be read, in words.

import type { CsvDays, CsvDelimiter, CsvNumbers } from "@loom/contract";

export const delimiterNames: Record<CsvDelimiter, string> = {
  ",": "Comma",
  ";": "Semicolon",
  "\t": "Tab",
  "|": "Upright line",
};
export const numberExamples: Record<CsvNumbers, string> = {
  comma: "1.234,56",
  point: "1,234.56",
};
export const dayExamples: Record<CsvDays, string> = {
  day: "31/12/2026",
  month: "12/31/2026",
};
