// An import in words: how many rows come in, and what of the file doesn't.

import { counted, type CsvDays, type CsvDelimiter, type CsvNumbers } from "@loom/contract";
import type { CsvPlan } from "@loom/databases";

export const number = (count: number) => count.toLocaleString("en-GB");
export const rowsCounted = (count: number) => `${number(count)} ${count === 1 ? "row" : "rows"}`;

const are = (count: number) => (count === 1 ? "is" : "are");

/** "12 rows come in, 3 are there already, 1 is left out." */
export function whatComes({ rows, there, leftOut }: CsvPlan): string {
  if (rows.length === 0 && leftOut === 0) {
    return there === 1
      ? "Its row is there already."
      : `All ${rowsCounted(there)} are there already.`;
  }
  return `${[
    rows.length === 0
      ? "No row comes in"
      : `${rowsCounted(rows.length)} ${rows.length === 1 ? "comes" : "come"} in`,
    ...(there > 0 ? [`${number(there)} ${are(there)} there already`] : []),
    ...(leftOut > 0 ? [`${number(leftOut)} ${are(leftOut)} left out`] : []),
  ].join(", ")}.`;
}

export const misfitsCounted = (count: number) =>
  `${counted(count, "value")} ${count === 1 ? "doesn't" : "don't"} fit`;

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
