// The one order by hand a Database's rows have, which every View without a sorting
// shows: by dragging a row, by Alt+↑ and Alt+↓ in it, or from its "…". Where a View shows
// sub-items, a row that is dragged goes under the same row as those it is dropped among.

import type { BesidePage, Page } from "@loom/contract";
import { useDragOrder, type DragOrder } from "./use-drag-order.tsx";
import { upAndDown, useMovingRows, type KeepInSight, type RowMoves } from "./use-moving-rows.ts";
import type { SubItems } from "./use-sub-items.ts";

export interface RowOrder extends RowMoves, DragOrder {}

export function useRowOrder({
  rows,
  next,
  isSorted,
  keep,
  across = false,
  sub = null,
}: {
  /** Those that show. */
  rows: readonly Page[];
  /** The one after them, which "Show more" would show. */
  next: string | null;
  /** Whether the View sorts them. */
  isSorted: boolean;
  keep: KeepInSight;
  /** They stand side by side, as cards do. */
  across?: boolean;
  /** Where the View shows sub-items, a row goes among those that stand under the same one. */
  sub?: SubItems | null;
}): RowOrder {
  const ids = rows.map(({ id }) => id);
  const { move, focusGoesAlong, onArrow } = useMovingRows({ keep, drawn: ids });
  /** With `under` it stands there by what it links to. */
  const put = (id: string, to: BesidePage, under?: string[] | null) => {
    const row = rows.find((each) => each.id === id);
    if (!row) return;
    if (!sub || under === undefined) return move(row, { to });
    move(row, { to, holds: { values: { [sub.by.id]: under }, about: sub.by } });
  };
  const drag = useDragOrder({
    ids,
    across,
    withheld: isSorted,
    within: sub?.isWithin,
    stays:
      sub === null
        ? undefined
        : (id, before) => {
            const at = before ?? next;
            if (at !== null && sub.isWithin(at, id)) return true;
            const after = ids.slice(ids.indexOf(id)).find((each) => !sub.isWithin(each, id));
            return at === (after ?? next) && sub.valueBeside(id, at) === undefined;
          },
    // Where it is dropped it stands under what the ones there do.
    place: (id, before) => {
      const at = before ?? (sub ? next : null);
      if (at !== null) return put(id, { beside: at, edge: "before" }, sub?.valueBeside(id, at));
      // Under all that show, by itself: the last of those that stand so is somewhere above.
      const last = ids.findLast(
        (each) => each !== id && (!sub || sub.placeOf(each)?.parent === null),
      );
      if (last) put(id, { beside: last, edge: "after" }, sub?.valueBeside(id, null));
    },
  });
  const steps = upAndDown({
    isSorted,
    besideOf: (id) => sub?.siblingsOf(id) ?? ids,
    onLevel: sub !== null,
    hasMore: () => next !== null,
    go: (id, to) => {
      focusGoesAlong(id);
      drag.glides();
      put(id, to);
    },
  });
  return {
    ...drag,
    ...steps,
    depthAt: (id) => {
      const beside = drag.lineAt(id) === "end" ? next : id;
      return (beside !== null && sub?.placeOf(beside)?.depth) || 0;
    },
    onKeyDown: (id) => (event) =>
      onArrow(
        event,
        (arrow) =>
          ({
            ArrowUp: () => steps.step(id, -1),
            ArrowDown: () => steps.step(id, 1),
            ArrowLeft: sub ? () => sub.goOut(id) : undefined,
            ArrowRight: sub ? () => sub.goUnder(id) : undefined,
          })[arrow],
      ),
  };
}
