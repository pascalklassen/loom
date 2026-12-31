// What stands at the left of a row under the pointer: the six dots by which it is dragged, and
// the tick that picks it (selected-rows.tsx). They are in the room beside the rows, so nothing
// in them moves as they show. By its title a row is dragged too; a card has no dots, since all
// of it is one.

import type { Page } from "@loom/contract";
import { DragHandle } from "@loom/ui/components/drag-handle";
import { cn } from "@loom/ui/lib/class-names";
import { use, useEffect, useState, type CSSProperties, type RefObject } from "react";
import { RowsPicked, TickBeside } from "./selected-rows.tsx";
import type { DragOrder } from "./use-drag-order.tsx";

const notWhileDragging = "z-20 in-data-dragging:invisible";

/** Of a row that stands in a list, which is dragged as a whole: a press on them is one on it. */
export const RowHandle = ({ className }: { className?: string }) => (
  <span
    data-row-handle=""
    className={cn(
      notWhileDragging,
      "absolute -left-12.5 opacity-0 group-hover/row:opacity-100 group-data-filled/row:-left-10.5",
      className,
    )}
  >
    <DragHandle />
  </span>
);

const nameOf = (rowId: string) => `--row-${rowId}`;

/** For a row of a table: what stands beside it is placed by it. */
export const besideMark = (rowId: string): CSSProperties => ({ anchorName: nameOf(rowId) });

/**
 * Beside a table's rows. What scrolls sideways would cut them off, so they are none of its,
 * and are placed by the row they are about: the one the pointer was over last, and while rows
 * are picked every one, for its tick.
 */
export function BesideRows({
  frame,
  rows,
  source,
}: {
  /** What the table stands in, which has `besideScope`. */
  frame: RefObject<HTMLDivElement | null>;
  /** Those that show. */
  rows: readonly Page[];
  source: DragOrder["source"];
}) {
  const [over, setOver] = useState<string | null>(null);
  const isPicking = use(RowsPicked)?.isOn ?? false;
  useEffect(() => {
    const around = frame.current!;
    const gone = new AbortController();
    const on = { signal: gone.signal };
    const leave = () => setOver(null);
    around.addEventListener(
      "pointermove",
      ({ target, pointerType }) => {
        if (pointerType === "touch" || !(target instanceof Element)) return;
        // While something is dragged it is no other's turn.
        if ("dragging" in document.documentElement.dataset) return leave();
        const beside = target.closest<HTMLElement>("[data-beside-row]");
        const row = target.closest<HTMLElement>("tr[data-row]");
        setOver(beside?.dataset["besideRow"] ?? row?.dataset["row"] ?? null);
      },
      on,
    );
    around.addEventListener("pointerleave", leave, on);
    return () => gone.abort();
  }, [frame]);
  return rows
    .filter(({ id }) => isPicking || id === over)
    .map((row) => {
      const { onPointerDown } = source(row.id);
      return (
        <span
          key={row.id}
          data-beside-row={row.id}
          style={{ positionAnchor: nameOf(row.id), top: "anchor(top)" }}
          // As high as a row with one line.
          className={cn(
            notWhileDragging,
            "absolute right-full flex h-list-row items-center touch:hidden",
          )}
        >
          {row.id === over && onPointerDown && (
            <span data-row-handle="">
              <DragHandle onPointerDown={onPointerDown} />
            </span>
          )}
          <TickBeside row={row} />
        </span>
      );
    });
}

/** The same row can show in another View of the page, and there it has the same name. */
export const besideScope: CSSProperties = { anchorScope: "all" };
