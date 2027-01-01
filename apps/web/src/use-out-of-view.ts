import { useEffect, useState, type RefObject } from "react";

/** Whether `end`, the last thing in what scrolls, is scrolled out of `view`. */
export function useOutOfView(
  end: RefObject<Element | null>,
  view: RefObject<Element | null>,
): boolean {
  const [out, setOut] = useState(false);
  useEffect(() => {
    if (!end.current) return;
    const observer = new IntersectionObserver(([entry]) => entry && setOut(!entry.isIntersecting), {
      root: view.current,
    });
    observer.observe(end.current);
    return () => observer.disconnect();
  }, [end, view]);
  return out;
}
