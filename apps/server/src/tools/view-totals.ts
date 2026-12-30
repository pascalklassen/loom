// What a View's totals and groups come to, as an agent reads it with the rows. They are
// worked out for the Session: over the rows it sees, and one that a Formula gives out of
// Pages it doesn't see says so instead.

import { counted, pageTitle, rowsIn, type Day, type Page, type ViewSettings } from "@loom/contract";
import {
  conditionsOf,
  groupsFrom,
  groupsInWords,
  groupsOf,
  rowsOf,
  sortsOf,
  totalInFull,
  totalInWords,
  totalsShown,
  workTotal,
  type ThisPage,
  type WorkedOut,
} from "@loom/databases";
import type { DatabaseSetup } from "@loom/contract";
import { goesByUnseen } from "./sight.ts";

/** How many groups are told of. */
const groupsTold = 60;

export interface TotalsOf {
  worked: Pick<WorkedOut<DatabaseSetup>, "setup" | "valuesOf" | "failureOf" | "namesUnseen">;
  today: Day;
  /** The Pages the Session sees. */
  seen: readonly Page[];
  database: Page;
  /** Where the View stands, for one in a Page's text. */
  page?: ThisPage;
}

/** The lines under what is said of a View: its totals, then each group with its own. None for a View without either. */
export function totalsForAgent(
  view: ViewSettings,
  { worked, today, seen, database, page }: TotalsOf,
): string[] {
  const { setup, valuesOf } = worked;
  const totals = totalsShown(setup, view);
  const from = groupsFrom(setup, view);
  const by = groupsInWords(setup, view);
  if (totals.length === 0 && by === null) return [];
  const all = rowsIn(seen, database);
  const goesBy = [...conditionsOf(setup, view), ...sortsOf(setup, view)];
  if (from.by) goesBy.push({ property: from.by.id, down: false });
  if (goesBy.some(({ property }) => goesByUnseen(worked, property, all))) return [];
  const rows = rowsOf(all, { setup, view, valuesOf, today, page });
  const over = (some: readonly Page[]) =>
    totals.map((total) => {
      const came = workTotal(some, total, worked);
      const words = totalInWords(came) || "nothing";
      const row = "failure" in came && seen.find(({ id }) => id === came.row);
      return `${totalInFull(total)} ${words}${row ? ` (${pageTitle(row)})` : ""}`;
    });
  const lines = totals.length > 0 ? [`Totals: ${over(rows).join(", ")}`] : [];
  if (by === null || !from.by) return lines;
  const titleOf = (id: string) => {
    const linked = seen.find((each) => each.id === id);
    return linked ? pageTitle(linked) : "a Page this chat doesn't see";
  };
  const groups = groupsOf(rows, from, { valuesOf, setup, view, titleOf });
  for (const { name, rows: its } of groups.slice(0, groupsTold)) {
    lines.push(`${name}: ${[counted(its.length, "row"), ...over(its)].join(", ")}`);
  }
  if (groups.length > groupsTold) lines.push(`and ${groups.length - groupsTold} more groups`);
  return lines;
}
