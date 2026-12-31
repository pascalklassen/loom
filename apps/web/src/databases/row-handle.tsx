// The six dots at the left of a row, under the pointer, by which it is dragged. They stand in
// the room beside the rows, so nothing in them moves as they show. By its title a row is
// dragged too; a card has no dots, since all of it is one.

import { DragHandle } from "@loom/ui/components/drag-handle";
import { cn } from "@loom/ui/lib/class-names";
import { useEffect, useState, type RefObject } from "react";
import type { DragOrder } from "./use-drag-order.tsx";

const beside = "absolute -left-5 z-20 in-data-dragging:invisible";

/** Of a row that stands in a list, which is dragged as a whole: a press on them is one on it. */
export const RowHandle = ({ className }: { className?: string }) => (
  <span
    data-row-handle=""
    className={cn(beside, "opacity-0 group-hover/row:opacity-100", className)}
  >
    <DragHandle />
  </span>
);

/** As high as a row with one line. */
const aLine = 38;

/**
 * Of a table's rows. What scrolls sideways would cut them off, so they are none of its, and
 * stand beside the row the pointer was over last.
 */
export function RowHandles({
  frame,
  source,
}: {
  /** What the table stands in, which they are placed by. */
  frame: RefObject<HTMLDivElement | null>;
  source: DragOrder["source"];
}) {
  const [over, setOver] = useState<{ id: string; top: number } | null>(null);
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
        if (target.closest("[data-row-handle]")) return;
        const row = target.closest<HTMLElement>("tr[data-row]");
        if (!row) return leave();
        const { top, height } = row.getBoundingClientRect();
        const middle = top + Math.min(height, aLine) / 2 - around.getBoundingClientRect().top;
        const id = row.dataset["row"]!;
        setOver((now) => (now?.id === id && now.top === middle ? now : { id, top: middle }));
      },
      on,
    );
    around.addEventListener("pointerleave", leave, on);
    return () => gone.abort();
  }, [frame]);
  const onPointerDown = over && source(over.id).onPointerDown;
  if (!over || !onPointerDown) return null;
  return (
    <span data-row-handle="" className={cn(beside, "-translate-y-1/2")} style={{ top: over.top }}>
      <DragHandle onPointerDown={onPointerDown} />
    </span>
  );
}
