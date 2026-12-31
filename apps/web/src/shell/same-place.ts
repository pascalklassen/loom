// Back and Forward return to a page where it was scrolled; any other way opens it at
// its top. Each step in the history has its place, for as long as the window is open, and so
// a tab does that shows again.

import { useRouter } from "@tanstack/react-router";
import { useEffect, type RefObject } from "react";
import { useWindowTabs } from "./window-tabs.ts";

/** How long a page that comes back may take to be as long as it was. */
const waitsMs = 2000;

export function useSamePlace(main: RefObject<HTMLElement | null>): void {
  const router = useRouter();
  useEffect(() => {
    /** By the key the router gives each step. */
    const tops = new Map<string, number>();
    let stop: (() => void) | undefined;
    let tab = useWindowTabs.getState().shown;
    const leaving = router.subscribe("onBeforeNavigate", ({ fromLocation }) => {
      stop?.();
      const key = keyOf(fromLocation);
      if (key && main.current) tops.set(key, main.current.scrollTop);
    });
    const came = router.subscribe("onRendered", ({ toLocation, pathChanged }) => {
      const scroller = main.current;
      const { shown } = useWindowTabs.getState();
      // Two tabs may show the same place.
      const isElsewhere = pathChanged || shown !== tab;
      tab = shown;
      // An address with an anchor says itself where to go.
      if (!scroller || !isElsewhere || toLocation.hash) return;
      const top = tops.get(keyOf(toLocation) ?? "") ?? 0;
      stop = stayAt(scroller, () => top);
    });
    return () => {
      leaving();
      came();
      stop?.();
    };
  }, [router, main]);
}

const keyOf = (location: { state: object } | undefined): string | undefined =>
  // oxlint-disable-next-line no-underscore-dangle
  (location?.state as { __TSR_key?: string } | undefined)?.__TSR_key;

/**
 * Scrolls to where `top` says, also once what is on the page has loaded, unless the person
 * moves first. A place that `moves` with what is over it is gone to again until then.
 */
export function stayAt(
  scroller: HTMLElement,
  top: () => number,
  { moves: goesOn = false } = {},
): () => void {
  const go = () => {
    scroller.scrollTop = top();
  };
  go();
  const isThere = () => !goesOn && Math.abs(scroller.scrollTop - top()) <= 1;
  if (isThere()) return () => {};
  const over = new AbortController();
  const stop = () => {
    over.abort();
    grown.disconnect();
    clearTimeout(timer);
  };
  const grown = new ResizeObserver(() => {
    go();
    if (isThere()) stop();
  });
  for (const child of scroller.children) grown.observe(child);
  for (const moves of ["wheel", "pointerdown", "keydown"]) {
    scroller.addEventListener(moves, stop, { signal: over.signal, passive: true });
  }
  const timer = setTimeout(stop, waitsMs);
  return stop;
}
