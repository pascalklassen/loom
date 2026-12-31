// The room a View has: whether that is enough for a table and a board, or only for a list and
// one column, and how much of it is in sight. A View keeps its layout as a panel opens beside
// its Page (`pages/stays-put.tsx`), so part of it can go on under that. The line over the rows
// then is as wide as what is seen, and so is what scrolls sideways by itself.

import { createContext, useCallback, useState, type RefCallback } from "react";

/** Under this many pixels a View is narrow. */
export const narrowUnder = 560;
/** Of a View that has less in sight than this nothing comes along: it is reached sideways. */
const leastSeen = 240;
/** What is kept free before the panel, in pixels. */
const beforePanel = 24;

export interface Room {
  /** The room of the View itself counts, not the window's: one in a column is as narrow as one on a phone. */
  narrow: boolean;
  /** It goes on under what is beside the Page. `--view-seen` and `--view-whole` say how wide it is. */
  cut: boolean;
  /** What is in sight of it has no room for words on all of its buttons. */
  tight: boolean;
}

/** The room of the View around it. */
export const RoomContext = createContext<Pick<Room, "cut" | "tight">>({ cut: false, tight: false });

/** The line over the rows: it stays as the Page is scrolled sideways, and ends before the panel. */
export const inSight = "sticky left-14 w-(--view-seen)";
/** What scrolls sideways by itself: the same, and it goes on up to the panel. */
export const upToPanel = "sticky left-14 w-(--view-to-panel)";
/** The same for what goes 0.25rem beyond the View (`-m-1`), which has room for its focus ring. */
export const upToPanelWithRing = "sticky left-13 w-[calc(var(--view-to-panel)+0.25rem)]";

/** `ref` goes on the element whose width it is. A tile goes along with its dashboard. */
export function useRoom(isTile = false): Room & { ref: RefCallback<HTMLElement> } {
  const [room, setRoom] = useState<Room>(() => ({
    narrow: window.innerWidth < narrowUnder,
    cut: false,
    tight: false,
  }));
  const ref = useCallback(
    (element: HTMLElement) => {
      const page = isTile ? null : element.closest<HTMLElement>("[data-page-column], main");
      const measure = () => {
        const whole = element.clientWidth;
        // One that isn't laid out, under what covers it say, has no width of its own.
        if (whole === 0) return;
        const seen = page ? seenOf(element, page) : whole;
        const cut = seen < whole && seen >= leastSeen;
        // By the frame's own width: while the panel is dragged these stay as they are, or each
        // move would style everything in the View anew.
        const before = page ? page.offsetWidth - seen : 0;
        const says = (name: string, width: string) => {
          const now = cut ? width : "initial";
          if (element.style.getPropertyValue(name) !== now) element.style.setProperty(name, now);
        };
        // Columns in a text are what "cqw" goes by in them, and those stay as wide as they are.
        const inColumns = element.closest("[data-columns]") !== null;
        const upTo = (free: number) =>
          inColumns ? `${page!.offsetWidth - free}px` : `calc(100cqw - ${free}px)`;
        if (page) says("--view-seen", upTo(before));
        if (page) says("--view-to-panel", upTo(before - beforePanel));
        says("--view-whole", `${whole}px`);
        const next = { narrow: whole < narrowUnder, cut, tight: cut && seen < narrowUnder };
        setRoom((now) =>
          now.narrow === next.narrow && now.cut === next.cut && now.tight === next.tight
            ? now
            : next,
        );
      };
      // Before the first paint, so it never shows as the other one for a moment.
      measure();
      const observer = new ResizeObserver(measure);
      observer.observe(element);
      if (page) observer.observe(page);
      return () => observer.disconnect();
    },
    [isTile],
  );
  return { ref, ...room };
}

/** How much of its width shows while the page isn't scrolled sideways. */
function seenOf(element: HTMLElement, page: HTMLElement): number {
  const whole = element.clientWidth;
  const left =
    element.getBoundingClientRect().left - page.getBoundingClientRect().left + page.scrollLeft;
  return left + whole <= page.clientWidth ? whole : page.clientWidth - left - beforePanel;
}
