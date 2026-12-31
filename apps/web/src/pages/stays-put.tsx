// What keeps a Page laid out as wide as it is without anything beside it, so that no line and no
// column of it moves as that opens. What is under the panel then is reached sideways, as far as
// there is anything: the room beside the text isn't. What is pressed over a View comes along
// into sight by itself (`databases/use-room.ts`).

import type { CSSProperties, ReactNode } from "react";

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
  return (
    <div
      className={besides ? "w-(--with-text) min-w-full overflow-x-clip" : undefined}
      style={besides ? laidOut(widest) : undefined}
    >
      <div className={besides ? "w-(--as-alone)" : undefined}>{children}</div>
    </div>
  );
}

/** `--frame-alone` is the room the page and the panel share (globals.css). */
const laidOut = (widest: string) =>
  ({
    "--as-alone": "calc(var(--frame-alone) - var(--scrollbar))",
    // The column has 3.5rem free at its sides (`Writing` in open-page.tsx), and 1.5rem of it
    // come along, so that the text doesn't end at the panel's very edge.
    "--with-text": `calc(var(--as-alone) - (var(--as-alone) - min(var(--as-alone), ${widest})) / 2 - 2rem)`,
  }) as CSSProperties;
