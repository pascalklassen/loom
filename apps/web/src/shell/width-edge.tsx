// The edge at the left of something at the page's right, dragged to size: Code's right
// sidebar, and the card beside a page. The arrow keys move it too, and a double-click
// gives back the first width.

import { cn } from "@loom/ui/lib/class-names";
import { useEffect, useRef, type RefObject } from "react";
import type { HeldPage } from "./held-page.ts";

/** How far an arrow key moves the edge. */
const step = 16;

export function WidthEdge({
  label,
  of,
  width,
  range,
  setWidth,
  reset,
  hold,
  className,
}: {
  /** For a screen reader: "Width of the chat". */
  label: string;
  /** What it sizes. */
  of: RefObject<HTMLElement | null>;
  width: number;
  range: { least: number; most: number };
  setWidth: (width: number) => void;
  reset: () => void;
  /** Holds what is beside it for a drag, which then sets the width once it ends. */
  hold?: () => HeldPage | null;
  className?: string;
}) {
  const held = useRef<HeldPage | null>(null);
  const letGo = () => {
    if (!held.current) return;
    const last = held.current.letGo();
    held.current = null;
    setWidth(last);
  };
  // Closed by a key while it is dragged.
  useEffect(
    () => () => {
      held.current?.letGo();
      held.current = null;
    },
    [],
  );
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={width}
      aria-valuemin={range.least}
      aria-valuemax={range.most}
      tabIndex={0}
      className={cn(
        "z-10 w-0 cursor-col-resize touch-none outline-none",
        // Wider to grab than the line it shows.
        "after:absolute after:inset-y-0 after:-inset-x-1 touch:after:-inset-x-2",
        "before:absolute before:inset-y-0 before:-left-px before:w-0.5",
        "hover:before:bg-strong focus-visible:before:bg-ring active:before:bg-strong",
        className,
      )}
      onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
      onPointerMove={(event) => {
        if (event.buttons !== 1 || !of.current) return;
        const dragged = of.current.getBoundingClientRect().right - event.clientX;
        held.current ??= hold?.() ?? null;
        if (held.current) held.current.resize(dragged);
        else setWidth(dragged);
      }}
      // Also where the pointer is taken away, by the window that loses the focus say.
      onLostPointerCapture={letGo}
      onPointerUp={letGo}
      onDoubleClick={reset}
      onKeyDown={(event) => {
        // As it shows, which a small window may hold below what was asked for.
        const shown = of.current?.getBoundingClientRect().width ?? width;
        if (event.key === "ArrowLeft") setWidth(shown + step);
        else if (event.key === "ArrowRight") setWidth(shown - step);
        else if (event.key === "Home") setWidth(range.most);
        else if (event.key === "End") setWidth(range.least);
        else return;
        event.preventDefault();
      }}
    />
  );
}
