// A row that is dragged to where it gets another value: into a column of a board, or onto
// a day of a calendar. What it is dropped on says where that would be. Nothing is dragged
// on a touch screen: menus and keys do the same there.

import { touchSized } from "@loom/ui/lib/touch";
import { use, useEffect, useState, type DragEvent } from "react";
import { OnlyToRead } from "./only-to-read.ts";
import type { DragOrder } from "./use-drag-order.tsx";

export interface RowDrag<Aim> extends Pick<DragOrder, "isDragged" | "source"> {
  /** Where a drop now would go. */
  aim: Aim | undefined;
  /** For what takes it. `aimAt` answers with undefined where a drop would do nothing. */
  target: (
    aimAt: (id: string, event: DragEvent) => Aim | undefined,
  ) => ReturnType<DragOrder["target"]>;
}

export function useRowDrag<Aim>(drop: (id: string, aim: Aim) => void): RowDrag<Aim> {
  const onlyToRead = use(OnlyToRead);
  const [drag, setDrag] = useState<{ id: string; aim?: Aim | undefined } | null>(null);
  // A row that goes elsewhere in another window while it is dragged here is drawn anew, and
  // then its drag ends without a word. No pointer moves during a drag, so the next that does
  // tells.
  const isDragging = drag !== null;
  useEffect(() => {
    if (!isDragging) return;
    const over = new AbortController();
    for (const next of ["pointermove", "pointerdown"]) {
      document.addEventListener(next, () => setDrag(null), { capture: true, signal: over.signal });
    }
    return () => over.abort();
  }, [isDragging]);
  const aim = (next: Aim | undefined) =>
    setDrag((now) =>
      now && JSON.stringify(now.aim) !== JSON.stringify(next) ? { id: now.id, aim: next } : now,
    );
  return {
    aim: drag?.aim,
    isDragged: (id) => drag?.id === id,
    source: (id) => ({
      draggable: !onlyToRead && !touchSized(),
      onDragStart: (event) => {
        // Words picked in a field are dragged by themselves.
        if (event.target !== event.currentTarget) return;
        event.stopPropagation();
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("application/x-loom-order", id);
        setDrag({ id });
      },
      onDragEnd: () => setDrag(null),
    }),
    target: (aimAt) => ({
      onDragOver: (event) => {
        // Of this View: what comes from elsewhere is none of its rows.
        if (!drag) return;
        const next = aimAt(drag.id, event);
        aim(next);
        if (next === undefined) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
      },
      onDragLeave: (event) => {
        const to = event.relatedTarget;
        if (!(to instanceof Node && event.currentTarget.contains(to))) aim(undefined);
      },
      onDrop: (event) => {
        const now = drag ? aimAt(drag.id, event) : undefined;
        if (!drag || now === undefined) return;
        event.preventDefault();
        drop(drag.id, now);
        setDrag(null);
      },
    }),
  };
}
