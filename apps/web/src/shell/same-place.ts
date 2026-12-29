// Back and Forward return to a page where it was scrolled; any other way opens it at
// its top. Each step in the history has its place, for as long as the window is open.

import { useRouter } from "@tanstack/react-router";
import { useEffect, type RefObject } from "react";

/** How long a page that comes back may take to be as long as it was. */
const waitsMs = 2000;

export function useSamePlace(main: RefObject<HTMLElement | null>): void {
  const router = useRouter();
  useEffect(() => {
    /** By the key the router gives each step. */
    const tops = new Map<string, number>();
    let stop: (() => void) | undefined;
    const leaving = router.subscribe("onBeforeNavigate", ({ fromLocation }) => {
      stop?.();
      const key = keyOf(fromLocation);
      if (key && main.current) tops.set(key, main.current.scrollTop);
    });
    const came = router.subscribe("onRendered", ({ toLocation, pathChanged }) => {
      const scroller = main.current;
      // An address with an anchor says itself where to go.
      if (!scroller || !pathChanged || toLocation.hash) return;
      stop = scrollTo(scroller, tops.get(keyOf(toLocation) ?? "") ?? 0);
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

/** Scrolls there, also once what is on the page has loaded, unless the person moves first. */
function scrollTo(scroller: HTMLElement, top: number): () => void {
  scroller.scrollTop = top;
  const isThere = () => Math.abs(scroller.scrollTop - top) <= 1;
  if (isThere()) return () => {};
  const over = new AbortController();
  const stop = () => {
    over.abort();
    grown.disconnect();
    clearTimeout(timer);
  };
  const grown = new ResizeObserver(() => {
    scroller.scrollTop = top;
    if (isThere()) stop();
  });
  for (const child of scroller.children) grown.observe(child);
  for (const moves of ["wheel", "pointerdown", "keydown"]) {
    scroller.addEventListener(moves, stop, { signal: over.signal, passive: true });
  }
  const timer = setTimeout(stop, waitsMs);
  return stop;
}
