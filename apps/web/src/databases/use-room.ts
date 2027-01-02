// The room a View has: whether that is enough for a table and a board, or only for a list and
// one column, and how much of it is in sight. A View keeps its layout as a panel opens beside
// its Page (`pages/stays-put.tsx`), so part of it can go on under that. The line over the rows
// then is as wide as what is seen, and so is what scrolls sideways by itself.

import {
  createContext,
  use,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type RefCallback,
  type RefObject,
} from "react";
import { isHeld } from "../shell/held-page.ts";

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

/** Keeps `--view-seen`, `--view-to-panel` and `--view-whole` on an element, until it is let go of. */
type Tell = RefCallback<HTMLElement>;

/** The room of the View around it. */
export const RoomContext = createContext<Pick<Room, "cut" | "tight"> & { tell: Tell }>({
  cut: false,
  tight: false,
  tell: () => {},
});

/**
 * For an element that is as wide as what is seen of its View, or as all of it. Each has the
 * widths itself, and nothing in it does (`@property` in globals.css): on the View they would
 * have everything in it styled anew whenever one changes, at each move of an edge that is dragged.
 */
export function useViewWidths(of: RefObject<HTMLElement | null>): void {
  const { tell } = use(RoomContext);
  useLayoutEffect(() => tell(of.current), [tell, of]);
}

/** The line over the rows: it stays as the Page is scrolled sideways, and ends before the panel. */
export const inSight = "sticky left-14 w-(--view-seen)";
/** What scrolls sideways by itself: the same, and it goes on up to the panel. */
export const upToPanel = "sticky left-14 w-(--view-to-panel)";
/** The same for what goes 0.25rem beyond the View (`-m-1`), which has room for its focus ring. */
export const upToPanelWithRing = "sticky left-13 w-[calc(var(--view-to-panel)+0.25rem)]";

/** `ref` goes on the element whose width it is. A tile goes along with its dashboard. */
export function useRoom(isTile = false): Room & { ref: RefCallback<HTMLElement>; tell: Tell } {
  const [room, setRoom] = useState<Room>(() => ({
    narrow: window.innerWidth < narrowUnder,
    cut: false,
    tight: false,
  }));
  const told = useRef(new Set<HTMLElement>());
  const widths = useRef<Readonly<Record<string, string>>>({});
  const tell = useCallback<Tell>((element) => {
    if (!element) return;
    told.current.add(element);
    Object.assign(element.dataset, { staysAsWide: "" });
    write(element, widths.current);
    return () => void told.current.delete(element);
  }, []);
  const ref = useCallback(
    (element: HTMLElement) => {
      const page = isTile ? null : element.closest<HTMLElement>("[data-page-column], main");
      const measure = () => {
        // Once it is let go of it is measured again.
        if (page && isHeld(page)) return;
        const whole = element.clientWidth;
        // One that isn't laid out, under what covers it say, has no width of its own.
        if (whole === 0) return;
        const seen = page ? seenOf(element, page) : whole;
        const cut = seen < whole && seen >= leastSeen;
        // By the frame's own width: while the panel is dragged these stay as they are.
        const before = page ? page.offsetWidth - seen : 0;
        // Columns in a text are what "cqw" goes by in them, and those stay as wide as they are.
        const inColumns = element.closest("[data-columns]") !== null;
        const upTo = (free: number) =>
          inColumns ? `${page!.offsetWidth - free}px` : `calc(100cqw - ${free}px - var(--held))`;
        widths.current = {
          "--view-seen": cut ? upTo(before) : "",
          "--view-to-panel": cut ? upTo(before - beforePanel) : "",
          "--view-whole": cut ? `${whole}px` : "",
        };
        for (const each of told.current) write(each, widths.current);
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
      // Let go of because the panel closed, the Page stays as wide as it was while it was held.
      const letGo = new MutationObserver(measure);
      const both = page?.closest("[data-page-and-beside]");
      if (both) letGo.observe(both, { attributeFilter: ["data-held"] });
      return () => {
        observer.disconnect();
        letGo.disconnect();
      };
    },
    [isTile],
  );
  return { ref, tell, ...room };
}

/** Without a width an element has none of that name. */
function write({ style }: HTMLElement, widths: Readonly<Record<string, string>>): void {
  for (const [name, width] of Object.entries(widths)) {
    if (style.getPropertyValue(name) !== width) style.setProperty(name, width);
  }
}

/** How much of its width shows while the page isn't scrolled sideways. */
function seenOf(element: HTMLElement, page: HTMLElement): number {
  const whole = element.clientWidth;
  const left =
    element.getBoundingClientRect().left - page.getBoundingClientRect().left + page.scrollLeft;
  return left + whole <= page.clientWidth ? whole : page.clientWidth - left - beforePanel;
}
