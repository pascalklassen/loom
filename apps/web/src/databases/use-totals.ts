// What a View's totals come to, as they show: over all its rows that fit, and over those
// of a group. One that can't be worked out says so and for which row.

import { pageTitle, titleColumn, type Day, type Page, type TotalKind } from "@loom/contract";
import {
  colourOfTotal,
  totalInWords,
  totalName,
  totalKindName,
  totalsOfColumn,
  totalsShown,
  workTotal,
  type CountingTotal,
  type Total,
} from "@loom/databases";
import type { Property, RowColour, View } from "@loom/contract";
import { t } from "@loom/language";
import { useMemo } from "react";
import type { MenuOfChoices } from "../shell/tree-menu.tsx";
import type { OpenDatabase } from "./database-query.ts";
import { useSaidFrom } from "./shown-rows.ts";
import type { ViewHandle } from "./view-changes.ts";

export interface ShownTotal extends CountingTotal {
  /** The Property's id, or `titleColumn`. */
  column: string;
  /** What it is called over a list, where no column says of what it is: "Average Hours". */
  name: string;
  /** What it is called where the column does: "Sum", or as the person has it. */
  caption: string;
  /** "12", "#DIV/0!", "…" while that isn't known; "" where nothing has a value. */
  words: string;
  /** Why it can't be worked out, with the row it can't be for. */
  why?: string;
  /** What came out; not there while which rows fit isn't known. */
  came?: Total;
  /** What a rule of the View makes of it where it stands by itself. */
  colour: RowColour | null;
}

export interface Totals {
  all: ShownTotal[];
  of: (rows: readonly Page[]) => ShownTotal[];
}

const waits = "…";

export function useTotals({
  view,
  database,
  fitting,
  unsure,
  today,
}: {
  view: View;
  database: OpenDatabase;
  fitting: readonly Page[];
  /** Which rows fit isn't known yet. */
  unsure: boolean;
  today: Day;
}): Totals {
  const from = useSaidFrom(today);
  return useMemo(() => {
    const counting = totalsShown(database.setup, view);
    const of = (rows: readonly Page[]) =>
      counting.map((total): ShownTotal => {
        const shown = {
          ...total,
          column: total.property?.id ?? titleColumn,
          name: totalName(total),
          caption: total.label ?? totalKindName(total.total),
          colour: null,
        };
        if (unsure) return { ...shown, words: waits };
        const worked = workTotal(rows, total, database);
        const words = totalInWords(worked, from);
        if (!("failure" in worked)) {
          const colour = colourOfTotal(worked, { setup: database.setup, view, today });
          return { ...shown, words, came: worked, colour };
        }
        const row = rows.find(({ id }) => id === worked.row);
        const { why } = worked.failure;
        return { ...shown, words, came: worked, why: row ? `“${pageTitle(row)}”: ${why}` : why };
      });
    return { all: of(fitting), of };
  }, [view, database, fitting, unsure, today, from]);
}

/** The totals a column can have, to pick one of or none. Null where it can have none. */
export function totalChoices(
  { view, change }: ViewHandle,
  property: Property | undefined,
): MenuOfChoices | null {
  const kinds = totalsOfColumn(property);
  if (kinds.length === 0) return null;
  const column = property?.id ?? titleColumn;
  const now = view.totals.find((each) => each.property === column)?.total;
  const choice = (label: string, total: TotalKind | null) => ({
    label,
    picked: (now && kinds.includes(now) ? now : null) === total,
    run: () => change({ column: { id: column, total } }),
  });
  return {
    label: t("databases.lines.total"),
    choices: [
      choice(t("databases.lines.noTotal"), null),
      ...kinds.map((kind) => choice(totalKindName(kind), kind)),
    ],
  };
}
