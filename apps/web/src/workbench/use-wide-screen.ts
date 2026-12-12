// What the screen is like, as CSS media queries say. Below Tailwind's `md`
// (48rem) the workbench lays out for a phone (docs/STYLEGUIDE.md, Small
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

/** Whether the screen is wide enough for docking. */
export function useWideScreen(): boolean {
  return useMedia("(min-width: 48rem)");
}

/** Whether the main pointer is a finger: a phone's or a tablet's touch screen. */
export function useTouchScreen(): boolean {
  return useMedia("(pointer: coarse)");
}
