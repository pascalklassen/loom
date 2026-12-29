// Marks what a search found in what the page shows, whoever drew it: by the
// browser's own highlights, which leave the elements alone, so neither the editor nor
// React notices. The look is `::highlight(found)` in globals.css. A browser without
// them (Firefox before 140) still goes to the passage.

import { holdsEvery, passageIn } from "@loom/contract";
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
  // A line with only some of the words is no match when a picture has all of them.
  const toPicture =
    passage && holdsEvery(passage.line, words) ? null : showNamed(root, words, scroller);
  if (toPicture || !passage) return toPicture;
  const { start, marks, from } = passage;
  bringIntoSight(range(start + from, start + from + 1), scroller);
  return marked(marks.map((mark) => range(start + mark.start, start + mark.end)));
}

/**
 * The same for words that a file in the Page says: its line, by its Attachment, comes
 * into sight, and its name is marked.
 */
export function markFile(
  root: Element,
  attachmentId: string,
  scroller: HTMLElement,
): (() => void) | null {
  const line = root.querySelector(`[data-attachment="${CSS.escape(attachmentId)}"]`);
  const drawnName = line?.querySelector(".file-name");
  if (!drawnName) return null;
  const range = document.createRange();
  range.selectNodeContents(drawnName);
  bringIntoSight(range, scroller);
  return marked([range]);
}

/** Marks these until the person clicks or types, or until the answer is called. */
function marked(ranges: readonly Range[]): () => void {
  if (!("highlights" in CSS)) return () => {};
  const highlight = new Highlight(...ranges);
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

/** A picture's name isn't drawn, so the picture itself is brought into sight. */
function showNamed(
  root: Element,
  words: readonly string[],
  scroller: HTMLElement,
): (() => void) | null {
  const named = [...root.querySelectorAll<HTMLElement>("[data-name]")];
  const found = named.find(({ dataset }) => holdsEvery(dataset["name"]!, words));
  if (!found) return null;
  const range = document.createRange();
  range.selectNodeContents(found);
  bringIntoSight(range, scroller);
  return () => {};
}
