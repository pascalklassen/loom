// Keeps the names over a table, and the totals under it, where its columns are: as wide, and as far to the side.
//
// The browser scrolls the table without waiting for the page's scripts, so names that a
// script moves come a frame after the rows under them, and the two shake against each
// other. So the names hang on the table's scrolling itself, as an animation that goes
// by how far the table is scrolled and not by the time. A browser that can't do that
// has the script alone.

import { useLayoutEffect } from "react";

export function useNamesOverTable(
  table: { current: HTMLElement | null },
  /** Holds one element for each column, its name or its total: the titles' first, "+" last. Null while there are none. */
  names: { current: HTMLElement | null },
  /** Which columns there are, and whether what they are for is there. */
  columns: string,
): void {
  useLayoutEffect(() => {
    const [scroller, head] = [table.current!, names.current];
    if (!head) return;
    const cells = [...scroller.querySelectorAll<HTMLElement>("thead > tr > *")];
    const grid = head.firstElementChild as HTMLElement;
    const [titles, add] = [grid.firstElementChild, grid.lastElementChild] as HTMLElement[];
    /** How far it can be scrolled. */
    let most = 0;
    let hanging: Animation[] = [];

    /** Where each stands once the table is scrolled this far: the titles and "+" stay. */
    const placesAt = (aside: number) =>
      [
        [grid, -aside],
        [titles!, aside],
        [add!, aside - most],
      ] as const;
    const placed = (by: number) => ({ transform: `translateX(${by}px)` });
    const follow = () => {
      for (const [each, by] of placesAt(scroller.scrollLeft)) Object.assign(each.style, placed(by));
      showWhatGoesOn(scroller);
    };
    const hang = () => {
      for (const each of hanging) each.cancel();
      hanging = [];
      if (most <= 0 || !("ScrollTimeline" in window)) return;
      const timeline = new ScrollTimeline({ source: scroller, axis: "x" });
      const ends = placesAt(most);
      hanging = placesAt(0).map(([each, by], index) =>
        each.animate([placed(by), placed(ends[index]![1])], { timeline, fill: "both" }),
      );
    };
    // Written right here, before the page is painted: both always show the same widths.
    const fit = () => {
      const widths = cells.map((each) => each.getBoundingClientRect().width);
      grid.style.gridTemplateColumns = widths.map((width) => `${width}px`).join(" ");
      grid.style.width = `${widths.reduce((sum, width) => sum + width, 0)}px`;
      const now = scroller.scrollWidth - scroller.clientWidth;
      if (now !== most) {
        most = now;
        hang();
      }
      follow();
    };
    /** Scrolls the table to a name that got the focus. One that is pressed is in sight. */
    const reach = ({ target }: FocusEvent) => {
      const name = [...grid.children].find((each) => each.contains(target as Node));
      if (!(name instanceof HTMLElement) || name === titles || name === add || pressing) return;
      const left = name.offsetLeft - scroller.scrollLeft - titles!.offsetWidth;
      const right = left + name.offsetWidth;
      const room = scroller.clientWidth - titles!.offsetWidth - add!.offsetWidth;
      if (left < 0) scroller.scrollLeft += left;
      else if (right > room) scroller.scrollLeft += Math.min(left, right - room);
    };
    let pressing = false;
    const press = () => {
      pressing = true;
      // The focus comes right after it.
      setTimeout(() => (pressing = false));
    };

    fit();
    const over = new AbortController();
    const on = { signal: over.signal };
    scroller.addEventListener("scroll", follow, { ...on, passive: true });
    head.addEventListener("focusin", reach, on);
    head.addEventListener("mousedown", press, on);
    const observer = new ResizeObserver(fit);
    for (const each of [scroller, ...cells]) observer.observe(each);
    return () => {
      over.abort();
      observer.disconnect();
      for (const each of hanging) each.cancel();
    };
  }, [table, names, columns]);
}

/** Marks the table where it goes on under what stays: at its left, at its right. */
function showWhatGoesOn({ scrollLeft, scrollWidth, clientWidth, parentElement }: HTMLElement) {
  parentElement!.toggleAttribute("data-aside", scrollLeft > 0);
  parentElement!.toggleAttribute("data-more", scrollWidth - clientWidth - scrollLeft > 1);
}
