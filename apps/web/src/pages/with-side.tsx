// A Page with something beside it (`shell/side-place.tsx`), such as its history.
// Alone it scrolls with the frame, as every page does; beside something it
// scrolls by itself, at the same place. `over` covers the Page, which stays as it
// is under it: its caret, its place, and what it still has to send.

import { createContext, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { useWideScreen } from "../shell/use-wide-screen.ts";

/** Whether something covers the Page around it. */
export const Covered = createContext(false);

export function WithSide({
  children,
  over,
  side,
}: {
  children: ReactNode;
  over?: ReactNode;
  /** A `SidePlace`. */
  side?: ReactNode;
}) {
  const wide = useWideScreen();
  const column = useRef<HTMLDivElement>(null);
  const alone = !over && !side;
  // On a phone what is beside the Page lies over it.
  const covered = Boolean(over || (side && !wide));
  useSamePlace(column, alone);
  return (
    <div className={alone ? undefined : "relative flex h-full min-h-0"}>
      <div className={alone ? undefined : "relative min-w-0 flex-1"}>
        <div
          ref={column}
          data-page-column={alone ? undefined : ""}
          inert={covered}
          // What it layers in itself, such as Find's bar, stays under what covers it.
          className={alone ? undefined : "isolate h-full scroll-room-0 overflow-y-auto"}
        >
          <Covered value={covered}>{children}</Covered>
        </div>
        {over && <div className="absolute inset-0 isolate bg-background">{over}</div>}
      </div>
      {side}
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
