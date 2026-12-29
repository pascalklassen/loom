// Marks what a search found in what the page shows, whoever drew it: by the
// browser's own highlights, which leave the elements alone, so neither the editor nor
// React notices. The look is `::highlight(found)` in globals.css. A browser without
// them (Firefox before 140) still goes to the passage.

import { passageIn } from "@loom/contract";
import { bringIntoSight, drawnText, rangeOf } from "../find/drawn-text.ts";

const name = "found";

/**
 * Brings the passage the words lead to into sight and marks them in it, until the
 * person clicks or types. `scroller` is what scrolls the element. Answers how to take
 * the marks away before; null when the words aren't there.
 */
export function markPassage(
  root: Element,
  words: readonly string[],
  scroller: HTMLElement,
): (() => void) | null {
  const drawn = drawnText(root);
  const range = (start: number, end: number) => rangeOf(drawn, { start, end });
  const passage = passageIn([drawn.text], words);
  if (!passage) return null;
  const { start, marks, from } = passage;
  bringIntoSight(range(start + from, start + from + 1), scroller);
  if (!("highlights" in CSS)) return () => {};

  const highlight = new Highlight(
    ...marks.map((mark) => range(start + mark.start, start + mark.end)),
  );
  CSS.highlights.set(name, highlight);
  const clear = () => {
    // Another passage may be marked by now.
    if (CSS.highlights.get(name) === highlight) CSS.highlights.delete(name);
    window.removeEventListener("pointerdown", clear, true);
    window.removeEventListener("keydown", onKey, true);
  };
  const onKey = ({ key }: KeyboardEvent) => {
    if (!["Shift", "Control", "Alt", "Meta"].includes(key)) clear();
  };
  window.addEventListener("pointerdown", clear, true);
  window.addEventListener("keydown", onKey, true);
  return clear;
}
