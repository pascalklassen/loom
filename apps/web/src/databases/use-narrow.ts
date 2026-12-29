// Whether there is room for a table and a board, or only for a list and one column.
// It is the room of the View itself that counts, not the window's: a View beside a
// chat is as narrow as one on a phone.

import { useCallback, useState, type RefCallback } from "react";

/** Under this many pixels a View is narrow. */
export const narrowUnder = 560;

/** `ref` goes on the element whose width it is. */
export function useNarrow(): { ref: RefCallback<HTMLElement>; narrow: boolean } {
  const [narrow, setNarrow] = useState(() => window.innerWidth < narrowUnder);
  const ref = useCallback((element: HTMLElement) => {
    const measure = () => {
      // One that isn't laid out, under what covers it say, has no width of its own.
      if (element.clientWidth > 0) setNarrow(element.clientWidth < narrowUnder);
    };
    // Before the first paint, so it never shows as the other one for a moment.
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, narrow };
}
