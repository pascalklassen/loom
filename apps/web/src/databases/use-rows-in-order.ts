// The rows of a View as they are gone through one after the other, from where one is open
// beside it: in the order they stand there, without those that are folded away. The one
// that is open is drawn too, however many stand before it.

import type { Day, Page, Property, RowValues, View, ViewLayout } from "@loom/contract";
import { use, useEffect, useEffectEvent } from "react";
import { titleIn } from "./new-row.tsx";
import { RowsBeside, useTellOrder } from "./rows-beside.ts";
import { useShownRows } from "./shown-rows.ts";
import { cardsOf, type BoardColumns } from "./use-board-columns.ts";
import type { RowGroups } from "./use-row-groups.ts";
import type { Nest } from "./use-sub-items.ts";

interface InView {
  view: View;
  /** All that stand in it. */
  listed: readonly Page[];
  /** The same as they are drawn, where they stand in no groups: sub-items under their rows. */
  drawn: readonly Page[];
  /** Puts sub-items under their rows; null where the View shows none. */
  nest: Nest | null;
  groups: RowGroups | null;
  /** Of a board. */
  columns: BoardColumns | null;
  /** Of a calendar and a timeline: the Property that gives its days. */
  on: Property | null;
  valuesOf: (rowId: string) => RowValues;
  /** There is room for one column only. */
  narrow: boolean;
  /** How many show of rows that stand in no groups. */
  most: number;
}

export function useRowsInOrder(of: InView): void {
  useTellOrder(of.view.id, rowsInOrder(of));
  const shown = use(RowsBeside)?.shown;
  const draw = useEffectEvent((rowId: string) => drawn(rowId, of));
  useEffect(() => {
    if (shown !== undefined) draw(shown);
  }, [shown]);
}

const ids = (rows: readonly Page[]) => rows.map(({ id }) => id);

/** The day a row stands on, if any. */
function dayOf({ id }: Page, { on, valuesOf }: Pick<InView, "on" | "valuesOf">): Day | null {
  const day = on && valuesOf(id)[on.id];
  return typeof day === "string" && day !== "" ? day : null;
}

function rowsInOrder(of: InView): string[] {
  const { view, listed, groups, columns, on, narrow, nest } = of;
  if (withoutRows.includes(view.layout)) return [];
  const open = (some: readonly { isFolded: boolean; rows: readonly Page[] }[]) =>
    some.flatMap(({ isFolded, rows }) => (isFolded ? [] : ids(rows)));
  if (columns) return narrow ? ids(columns.picked?.rows ?? []) : open(columns.all);
  const nested = (rows: readonly Page[]) => (nest ? nest(rows).map(({ row }) => row) : rows);
  if (groups) return open(groups.all.map((group) => ({ ...group, rows: nested(group.rows) })));
  if (!on) return ids(nested(listed));
  // Those without a day are listed under the month, and under the lines of a timeline, which
  // stand in the View's own order.
  if (view.layout === "timeline") {
    const [placed, none] = [true, false].map((has) =>
      listed.filter((row) => (dayOf(row, of) !== null) === has),
    );
    return ids([...placed!, ...none!]);
  }
  const byDay = Map.groupBy(listed, (row) => dayOf(row, of));
  const days = [...byDay.keys()].filter((day) => day !== null).toSorted();
  return ids([...days, null].flatMap((day) => byDay.get(day) ?? []));
}

/** These show no rows of their own: a dashboard's are in its tiles. */
const withoutRows: readonly ViewLayout[] = ["figures", "chart", "dashboard"];

/** Has a row drawn that stands after those that show, or in another month. */
function drawn(rowId: string, of: InView): void {
  const { view, listed, drawn: standing, groups, columns, on, most } = of;
  // On a calendar a day of the month before may show it already.
  if (titleIn(view.id, rowId)) return;
  const { show, goTo } = useShownRows.getState();
  const parts = columns?.all ?? groups?.all;
  if (parts) {
    const part = parts.find(({ hidden }) => hidden.includes(rowId));
    if (part) {
      show(
        cardsOf(view.id, part.id),
        ids("drawn" in part ? part.drawn : part.rows).indexOf(rowId) + 1,
      );
    }
    return;
  }
  if (!on) {
    const at = ids(standing).indexOf(rowId);
    if (at >= most) show(view.id, at + 1);
    return;
  }
  const at = ids(listed).indexOf(rowId);
  if (at === -1) return;
  const day = dayOf(listed[at]!, of);
  if (day) goTo(view.id, day);
}
