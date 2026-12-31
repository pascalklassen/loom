// A Page with something beside it (`shell/side-place.tsx`), such as its history.
// Alone it scrolls with the frame, as every page does; beside something it
// scrolls by itself, at the same place. A chat or a row floats over its right part: the Page keeps
// its width, and scrolls sideways as far as the chat covers it. `over` covers the Page, which stays as it
// is under it: its caret, its place, and what it still has to send.

import { cn } from "@loom/ui/lib/class-names";
import {
  createContext,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import { useCardWidth, type Beside } from "../shell/side-width-store.ts";
import { useWideScreen } from "../shell/use-wide-screen.ts";

/** Whether something covers the Page around it. */
export const Covered = createContext(false);

export function WithSide({
  children,
  over,
  side,
  floats,
  widest,
}: {
  children: ReactNode;
  over?: ReactNode;
  /** A `SidePlace`. */
  side?: ReactNode;
  /** What `side` is, where it lies over the Page instead of beside it. */
  floats?: Beside | undefined;
  /** How wide the Page's column gets, as a CSS length (`pageWidest`). */
  widest: string;
}) {
  const wide = useWideScreen();
  const column = useRef<HTMLDivElement>(null);
  const alone = !over && !side;
  // On a phone what is beside the Page lies over it.
  const covered = Boolean(over || (side && !wide));
  const card = useCardWidth(floats ?? "history", floats !== undefined);
  const under = floats !== undefined && wide;
  useSamePlace(column, alone);
  return (
    <div className={alone ? undefined : "relative flex h-full min-h-0"}>
      <div className={alone ? undefined : "relative min-w-0 flex-1"}>
        <div
          ref={column}
          data-page-column={alone ? undefined : ""}
          inert={covered}
          // What it layers in itself, such as Find's bar, stays under what covers it.
          className={cn(
            !alone && "isolate h-full scroll-room-0 overflow-y-auto",
            // The caret and the focus stop short of the card, as at an edge.
            under && "grid scroll-pr-(--floats) grid-cols-[100%_var(--under)] items-start",
          )}
          style={under ? floating(card, widest) : undefined}
        >
          <div className={under ? "min-w-0" : undefined}>
            <Covered value={covered}>{children}</Covered>
          </div>
        </div>
        {over && <div className="absolute inset-0 isolate bg-background">{over}</div>}
      </div>
      {side}
    </div>
  );
}

/**
 * What a card over the Page comes to: `--floats` is the room it has at the right, and
 * `--under` how much of the Page's column lies under that, which it can scroll sideways.
 */
const floating = (card: string, widest: string) =>
  ({
    "--floats": `calc(${card} + 1.25rem)`,
    // The column has 3.5rem free at its sides (`Writing` in open-page.tsx).
    "--under": `max(0px, calc(var(--floats) - (100% - min(100%, ${widest})) / 2 - 3.5rem))`,
  }) as CSSProperties;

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
