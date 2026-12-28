// What the screen is like, as CSS media queries say. Below Tailwind's `md`
// (48rem) Loom lays out for a phone (docs/STYLEGUIDE.md, Small
// screens); a touch screen, at any width, drags nothing.

import { useSyncExternalStore } from "react";

function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (listener) => {
      const list = matchMedia(query);
      list.addEventListener("change", listener);
      return () => list.removeEventListener("change", listener);
    },
    () => matchMedia(query).matches,
  );
}

const wide = "(min-width: 48rem)";

/** Whether the window has room for the sidebar beside the page, and for docking in Code. */
export function useWideScreen(): boolean {
  return useMedia(wide);
}

export const isWideScreen = (): boolean => matchMedia(wide).matches;

/** Whether the main pointer is a finger: a phone's or a tablet's touch screen. */
export function useTouchScreen(): boolean {
  return useMedia("(pointer: coarse)");
}
