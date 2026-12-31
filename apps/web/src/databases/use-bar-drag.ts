// A bar of a timeline that is dragged along the days, or by one of its ends. It follows the
// pointer from day to day, and nothing is kept until it is let go. On a touch screen nothing
// is dragged: menus and keys do the same there.

import { daysIn, movedBy, type Span } from "@loom/databases";
import { touchSized } from "@loom/ui/lib/touch";
import { use, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { OnlyToRead } from "./only-to-read.ts";
import { useEscape } from "../use-escape.ts";

type Part = Parameters<typeof movedBy>[2];

/** Marks what is as wide as the stretch. */
export const stretchMark = { "data-stretch": "" };
/** So far the pointer moves in a press that isn't quite still. */
const still = 4;

export function useBarDrag(stretch: Span, give: (id: string, span: Span) => void) {
  const onlyToRead = use(OnlyToRead);
  const [drag, setDrag] = useState<{ id: string; part: Part; days: number } | null>(null);
  const from = useRef<{ x: number; aDay: number } | null>(null);
  const hasMoved = useRef(false);
  useEscape(drag !== null, () => {
    from.current = null;
    setDrag(null);
  });
  return {
    isDragged: (id: string) => drag?.id === id,
    /** Where it would be if it were let go now. */
    spanOf: (id: string, span: Span): Span =>
      drag?.id === id ? movedBy(span, drag.days, drag.part) : span,
    /** For the bar, and for each of its ends that can be dragged by itself. */
    source: (id: string, span: Span, part: Part) => ({
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        if (onlyToRead || touchSized() || event.button !== 0) return;
        event.stopPropagation();
        const { width } = event.currentTarget.closest("[data-stretch]")!.getBoundingClientRect();
        event.currentTarget.setPointerCapture(event.pointerId);
        from.current = { x: event.clientX, aDay: width / daysIn(stretch) };
        hasMoved.current = false;
        setDrag({ id, part, days: 0 });
      },
      onPointerMove: ({ clientX }: PointerEvent) => {
        if (!from.current || drag?.id !== id) return;
        const moved = clientX - from.current.x;
        if (Math.abs(moved) > still) hasMoved.current = true;
        const days = hasMoved.current ? Math.round(moved / from.current.aDay) : 0;
        if (days !== drag.days) setDrag({ ...drag, days });
      },
      onPointerUp: () => {
        from.current = null;
        if (drag?.id !== id) return;
        const to = movedBy(span, drag.days, drag.part);
        setDrag(null);
        if (to.from !== span.from || to.to !== span.to) give(id, to);
      },
      onPointerCancel: () => {
        from.current = null;
        setDrag(null);
      },
    }),
    /** The press that ends a drag isn't one on the way to the Page. */
    onClickCapture: (event: MouseEvent) => {
      if (!hasMoved.current) return;
      hasMoved.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  };
}
