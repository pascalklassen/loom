// An import in words: how many rows come in, and what of the file doesn't. The window
// says it over its preview, and Claude's tool in its answer.

import { counted } from "@loom/contract";
import type { CsvPlan } from "./imports.ts";
import { inLook } from "./numbers.ts";

export const withCommas = (count: number) => inLook(count);
export const rowsCounted = (count: number) =>
  `${withCommas(count)} ${count === 1 ? "row" : "rows"}`;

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
    ...(there > 0 ? [`${withCommas(there)} ${are(there)} there already`] : []),
    ...(leftOut > 0 ? [`${withCommas(leftOut)} ${are(leftOut)} left out`] : []),
  ].join(", ")}.`;
}

export const misfitsCounted = (count: number) =>
  `${counted(count, "value")} ${count === 1 ? "doesn't" : "don't"} fit`;
