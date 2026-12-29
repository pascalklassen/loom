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

/**
 * Whether what goes with writing stands in a bar at the foot, over the keyboard: on
 * a phone, and wherever the main pointer is a finger, which reaches nothing that
 * shows beside a block or drags it.
 */
export function useWritingAtFoot(): boolean {
  return useMedia("(max-width: 47.99rem), (pointer: coarse)");
}

/** Whether the main pointer is a finger: a phone's or a tablet's touch screen. */
export function useTouchScreen(): boolean {
  return useMedia("(pointer: coarse)");
}
