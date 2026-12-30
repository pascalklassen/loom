// An import in words: how many rows come in, and what of the file doesn't. The window
// says it over its preview, and Claude's tool in its answer.

import { t } from "@loom/language";
import type { CsvPlan } from "./imports.ts";
import { inLook } from "./numbers.ts";

export const withCommas = (count: number) => inLook(count);
export const rowsCounted = (count: number) =>
  t("databases.rows", { count, number: withCommas(count) });

const all = (count: number) => ({ count, number: withCommas(count) });

/** "12 rows come in, 3 are there already, 1 is left out." */
export function whatComes({ rows, there, leftOut }: CsvPlan): string {
  if (rows.length === 0 && leftOut === 0) return t("databases.csv.allThere", all(there));
  return `${[
    rows.length === 0 ? t("databases.csv.noneIn") : t("databases.csv.comeIn", all(rows.length)),
    ...(there > 0 ? [t("databases.csv.there", all(there))] : []),
    ...(leftOut > 0 ? [t("databases.csv.leftOut", all(leftOut))] : []),
  ].join(", ")}.`;
}

export const misfitsCounted = (count: number) => t("databases.csv.misfits", { count });
