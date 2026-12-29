// Marks what a search found in what the page shows, whoever drew it: by the
// browser's own highlights, which leave the elements alone, so neither the editor nor
// React notices. The look is `::highlight(found)` in globals.css. A browser without
// them (Firefox before 140) still goes to the passage.

import { fold, passageIn } from "@loom/contract";

/** What an element says, a line for each block in it, and the way back to where it stands. */
export function drawnText(root: Element): {
  text: string;
  range: (start: number, end: number) => Range;
} {
  const nodes: { node: Text; start: number }[] = [];
  const blocks = new Map<Element, Element>();
  let text = "";
  let before: Element | null = null;
  const walker = document.createTreeWalker(
    root,
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
    // What is only drawn, such as the icon in a link to a Page, is no part of what was found.
    (node) =>
      node instanceof Element
        ? node.matches("[data-not-text], [aria-hidden=true]")
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_SKIP
        : NodeFilter.FILTER_ACCEPT,
  );
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    const block = blockOf(node.parentElement!, blocks);
    if (before && block !== before) text += "\n";
    before = block;
    nodes.push({ node, start: text.length });
    text += node.data;
  }
  const at = (index: number) => {
    const found = nodes.findLast(({ start }) => start <= index)!;
    return [found.node, Math.min(index - found.start, found.node.length)] as const;
  };
  return {
    text,
    range: (start, end) => {
      const range = document.createRange();
      range.setStart(...at(start));
      const [node, offset] = at(end - 1);
      range.setEnd(node, offset + 1);
      return range;
    },
  };
}

/** The nearest element around some text that isn't part of its line. */
function blockOf(element: Element, known: Map<Element, Element>): Element {
  const seen = known.get(element);
  if (seen) return seen;
  const parent = element.parentElement;
  const inLine = getComputedStyle(element).display.startsWith("inline");
  const block = inLine && parent ? blockOf(parent, known) : element;
  known.set(element, block);
  return block;
}

const name = "found";

/**
 * Brings the passage the words lead to into sight and marks them in it, until the
 * person clicks or types. Answers how to take the marks away before; null when the
 * words aren't there.
 */
export function markPassage(root: Element, words: readonly string[]): (() => void) | null {
  const { text, range } = drawnText(root);
  const passage = passageIn([text], words);
  // A line with only some of the words is no match when a picture has all of them.
  const toPicture = passage && hasAll(passage.line, words) ? null : showNamed(root, words);
  if (toPicture || !passage) return toPicture;
  const { start, marks, from } = passage;
  bringIntoSight(range(start + from, start + from + 1));
  return marked(marks.map((mark) => range(start + mark.start, start + mark.end)));
}

/**
 * The same for words that a file in the Page says: its line, by its Attachment, comes
 * into sight, and its name is marked.
 */
export function markFile(root: Element, attachmentId: string): (() => void) | null {
  const line = root.querySelector(`[data-attachment="${CSS.escape(attachmentId)}"]`);
  const drawnName = line?.querySelector(".file-name");
  if (!drawnName) return null;
  const range = document.createRange();
  range.selectNodeContents(drawnName);
  bringIntoSight(range);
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

const hasAll = (text: string, words: readonly string[]): boolean => {
  const folded = fold(text);
  return words.every((word) => folded.includes(word));
};

/** A picture's name isn't drawn, so the picture itself is brought into sight. */
function showNamed(root: Element, words: readonly string[]): (() => void) | null {
  const named = [...root.querySelectorAll<HTMLElement>("[data-name]")];
  const found = named.find(({ dataset }) => hasAll(dataset["name"]!, words));
  if (!found) return null;
  const range = document.createRange();
  range.selectNodeContents(found);
  bringIntoSight(range);
  return () => {};
}

/** Scrolls what the range is in, so that it stands a third down from its top. */
function bringIntoSight(range: Range): void {
  let scroller: Element | null = range.startContainer.parentElement;
  while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) {
    scroller = scroller.parentElement;
  }
  if (!scroller) return;
  const { top, height } = scroller.getBoundingClientRect();
  scroller.scrollTop += range.getBoundingClientRect().top - top - height / 3;
}
