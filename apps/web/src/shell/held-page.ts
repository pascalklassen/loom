// The Page while the edge of the panel beside it is dragged. Only the panel moves then, over the
// Page, which isn't laid out again until the edge is let go of: with many tables that takes longer
// than a frame, and the panel would come after the pointer. Until then the Page has all the room
// (`[data-held]` in globals.css), so what it has further on shows as the panel gets narrower,
// and what is pressed over it stays where it was.

/** What stands on an element that reads `--held`, the room the Page has more than before. */
export const staysAsWide = { "data-stays-as-wide": "" };

export interface HeldPage {
  /** Makes the panel this wide, as far as it goes. */
  resize: (width: number) => void;
  /** Lays the Page out beside the panel again. Gives how wide that is. */
  letGo: () => number;
}

/** `null` beside what is no Page: Code has little to lay out, and goes along. */
export function holdPage(
  panel: HTMLElement,
  { least, most }: { least: number; most: number },
): HeldPage | null {
  const both = panel.closest<HTMLElement>("[data-page-and-beside]");
  const frame = both?.querySelector<HTMLElement>(":scope > [data-frame]");
  if (!both || !frame?.querySelector("[data-stays-put]")) return null;
  const whole = both.clientWidth;
  let now = panel.getBoundingClientRect().width;
  const resize = (width: number) => {
    // As `usePanelWidth` holds it.
    now = Math.min(whole * 0.7, most, Math.max(least, width));
    panel.style.width = `${now}px`;
  };
  // On each by itself: what inherits it would all be styled anew, which is the whole Page.
  const all = [...frame.querySelectorAll<HTMLElement>("[data-stays-as-wide]")];
  const more = `${whole - frame.clientWidth}px`;
  for (const { style } of all) style.setProperty("--held", more);
  resize(now);
  both.dataset["held"] = "";
  return {
    resize,
    letGo: () => {
      delete both.dataset["held"];
      for (const { style } of all) style.removeProperty("--held");
      panel.style.removeProperty("width");
      return now;
    },
  };
}

/** Whether this is in a Page that is held, whose width says nothing then. */
export const isHeld = (element: HTMLElement) => element.closest("[data-held]") !== null;
