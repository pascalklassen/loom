// What keeps a Page laid out as wide as it is without anything beside it, so that no line and no
// column of it moves as that opens. What is under the panel then is reached sideways, as far as
// there is anything: the room beside the text isn't. What is pressed over a View comes along
// into sight by itself (`databases/use-room.ts`).

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { staysAsWide } from "../shell/held-page.ts";

export function StaysPut({
  besides,
  widest,
  children,
}: {
  /** Whether something is beside the Page. */
  besides: boolean;
  /** How wide the Page's column gets, as a CSS length (`pageWidest`). */
  widest: string;
  children: ReactNode;
}) {
  const shown = useRef<HTMLDivElement>(null);
  const laidOut = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // The room that the page and the panel share.
    const both = shown.current!.closest<HTMLElement>("[data-page-and-beside]");
    if (!besides || !both) return;
    const [outer, inner] = [shown.current!.style, laidOut.current!.style];
    // As widths and not as properties of CSS: what is in the Page would inherit those, and all
    // of it would be styled anew with every step of a sidebar that slides.
    const measure = () => {
      const alone = `(${both.clientWidth}px - var(--scrollbar))`;
      inner.width = `calc${alone}`;
      // The column has 3.5rem free at its sides (`Writing` in open-page.tsx), and 1.5rem of it
      // come along, so that the text doesn't end at the panel's very edge. A Page that is held
      // (`shell/held-page.ts`) can be scrolled as far as before.
      outer.width = `calc(${alone} - (${alone} - min(${alone}, ${widest})) / 2 - 2rem + var(--held))`;
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(both);
    return () => {
      observer.disconnect();
      outer.width = inner.width = "";
    };
  }, [besides, widest]);
  return (
    <div
      ref={shown}
      data-stays-put={besides || undefined}
      {...staysAsWide}
      className={besides ? "min-w-full overflow-x-clip" : undefined}
    >
      <div ref={laidOut}>{children}</div>
    </div>
  );
}
