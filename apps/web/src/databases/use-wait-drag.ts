// Linking two rows of a timeline: the dot after a bar is dragged onto the row that is to wait
// for it. Esc lets go of it. On a touch screen nothing is dragged; there, and with the keys,
// the "…" of the row that waits does the same.

import { touchSized } from "@loom/ui/lib/touch";
import { useState, type PointerEvent } from "react";
import { useEscape } from "../use-escape.ts";
import { rowUnder } from "./use-staying-row.ts";

export interface WaitDrag {
  /** The row that the others are to wait for. */
  from: string;
  /** The row under the pointer, where that can wait for it. */
  over: string | null;
  /** Where the line begins and where the pointer is, in the box of the lines. */
  line: { x1: number; y1: number; x2: number; y2: number };
}

export function useWaitDrag({
  mayWait,
  link,
}: {
  /** Whether a row can be made to wait for this one. */
  mayWait: (rowId: string, from: string) => boolean;
  link: (rowId: string, from: string) => void;
}) {
  const [drag, setDrag] = useState<WaitDrag | null>(null);
  useEscape(drag !== null, () => setDrag(null));
  return {
    drag,
    source: (id: string) => ({
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        if (touchSized() || event.button !== 0) return;
        event.stopPropagation();
        event.preventDefault();
        const dot = event.currentTarget;
        dot.setPointerCapture(event.pointerId);
        const box = dot.closest("[data-stretch]")!.getBoundingClientRect();
        const { left, top, width, height } = dot.getBoundingClientRect();
        const x1 = left + width / 2 - box.left;
        const y1 = top + height / 2 - box.top;
        setDrag({ from: id, over: null, line: { x1, y1, x2: x1, y2: y1 } });
      },
      onPointerMove: ({ currentTarget, clientX, clientY }: PointerEvent<HTMLElement>) => {
        if (drag?.from !== id) return;
        const lines = currentTarget.closest("[data-stretch]")!;
        const box = lines.getBoundingClientRect();
        const row = rowUnder(lines, clientX, clientY);
        const over = row !== null && mayWait(row, id) ? row : null;
        const line = { ...drag.line, x2: clientX - box.left, y2: clientY - box.top };
        setDrag({ from: id, over, line });
      },
      onPointerUp: () => {
        setDrag(null);
        if (drag?.from === id && drag.over !== null) link(drag.over, id);
      },
      onPointerCancel: () => setDrag(null),
    }),
  };
}
