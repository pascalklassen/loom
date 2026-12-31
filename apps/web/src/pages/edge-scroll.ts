// While something is dragged over a Page, the Page scrolls on near its edges, also while the
// pointer rests there.

/** How close to its edges it does. */
const edge = 64;

/** What scrolls the text in `frame`: the frame's page, or its column while something is beside it. */
export const scrollerOf = (frame: HTMLElement): HTMLElement | null =>
  frame.closest<HTMLElement>("[data-page-column], main");

/** Scrolls until the function it gives is called; `scrolled` is told each time it did. */
export function scrollNearEdges(
  scroller: HTMLElement | null,
  /** How high the pointer is, or null while nothing is held. */
  pointerY: () => number | null,
  scrolled: () => void,
): () => void {
  let next = requestAnimationFrame(function scroll() {
    next = requestAnimationFrame(scroll);
    const y = pointerY();
    if (!scroller || y === null) return;
    const { top, bottom } = scroller.getBoundingClientRect();
    const by = y < top + edge ? -8 : y > bottom - edge ? 8 : 0;
    const before = scroller.scrollTop;
    if (by !== 0) scroller.scrollTop += by;
    if (scroller.scrollTop !== before) scrolled();
  });
  return () => cancelAnimationFrame(next);
}
