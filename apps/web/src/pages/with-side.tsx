// A Page with something beside it (`shell/side-place.tsx`), such as its history. The Page
// scrolls with the frame, as every page does, and stays laid out as it was (`stays-put.tsx`).
// `over` covers the Page, which stays as it is under it: its caret, its place, and what it still
// has to send. So does `side` on a phone. What is covered scrolls by itself, at the same place.

import { createContext, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { Beside } from "../shell/beside.tsx";
import { useWideScreen } from "../shell/use-wide-screen.ts";
import { StaysPut } from "./stays-put.tsx";

/** Whether something covers the Page around it. */
export const Covered = createContext(false);

export function WithSide({
  children,
  over,
  side,
  widest,
}: {
  children: ReactNode;
  over?: ReactNode;
  /** A `SidePlace`. */
  side?: ReactNode;
  /** How wide the Page's column gets, as a CSS length (`pageWidest`). */
  widest: string;
}) {
  const wide = useWideScreen();
  const column = useRef<HTMLDivElement>(null);
  const besides = Boolean(side) && wide;
  // On a phone what is beside the Page lies over it.
  const covered = Boolean(over || (side && !wide));
  const alone = !covered;
  useSamePlace(column, alone);
  return (
    <div className={alone ? undefined : "relative flex h-full min-h-0"}>
      <div className={alone ? undefined : "relative min-w-0 flex-1"}>
        <div
          ref={column}
          data-page-column={alone ? undefined : ""}
          inert={covered}
          // What it layers in itself, such as Find's bar, stays under what covers it.
          className={alone ? undefined : "isolate h-full scroll-room-0 overflow-auto"}
        >
          <StaysPut besides={besides} widest={widest}>
            <Covered value={covered}>{children}</Covered>
          </StaysPut>
        </div>
        {over && <div className="absolute inset-0 isolate bg-background">{over}</div>}
      </div>
      {wide ? side && <Beside>{side}</Beside> : side}
    </div>
  );
}

/** Keeps the column scrolled as it was while the frame and it take turns to scroll it. */
function useSamePlace(column: RefObject<HTMLElement | null>, alone: boolean): void {
  const top = useRef<number | null>(null);
  useLayoutEffect(() => {
    const scroller = alone ? column.current?.closest("main") : column.current;
    if (!scroller) return;
    if (top.current !== null) scroller.scrollTop = top.current;
    // Told after the next layout, so a column that just shrank hasn't overwritten it yet.
    const remember = () => {
      top.current = scroller.scrollTop;
    };
    scroller.addEventListener("scroll", remember, { passive: true });
    return () => scroller.removeEventListener("scroll", remember);
  }, [column, alone]);
}
