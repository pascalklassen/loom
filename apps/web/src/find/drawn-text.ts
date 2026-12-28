// The words of what is on the page, and where each letter of them is, so that a
// match can be marked and brought into sight without changing what is drawn.

import type { Mark } from "@loom/contract";

/** What stands within a line of text. Any other element starts a line of its own. */
export const inlineTags: ReadonlySet<string> = new Set(
  "a abbr b cite code del em i ins kbd mark q s small span strong sub sup u".split(" "),
);

/** Marks what is no part of the text, such as a caption of Loom's own. */
export const notText = { "data-not-text": "" };
/** Marks a button whose label is part of the text: a choice Claude gives. */
export const isText = { "data-text": "" };
const skipped =
  "[data-not-text], [aria-hidden=true], button:not([data-text]), textarea, select, style, svg";

export interface DrawnText {
  text: string;
  /** What it is drawn in, in order: each with where its letters start in `text`. */
  nodes: readonly { node: Text; at: number }[];
}

/** The text drawn in an element, whole: a line for each block in it. */
export function drawnText(element: Element): DrawnText {
  const nodes: { node: Text; at: number }[] = [];
  let text = "";
  for (const line of linesOf(element)) {
    if (text) text += "\n";
    for (const node of line) {
      nodes.push({ node, at: text.length });
      text += node.data;
    }
  }
  return { text, nodes };
}

/** The same, each block by itself. */
export function drawnBlocks(element: Element): DrawnText[] {
  return linesOf(element).map((line) => {
    let text = "";
    const nodes = line.map((node) => {
      const at = text.length;
      text += node.data;
      return { node, at };
    });
    return { text, nodes };
  });
}

/** The pieces of text in an element, by the line they stand in. */
function linesOf(element: Element): Text[][] {
  const lines: Text[][] = [];
  const walker = document.createTreeWalker(
    element,
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
    (node) =>
      node instanceof Element && node.matches(skipped)
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
  );
  let block: Element | null = null;
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node instanceof Text) {
      const within = blockOf(node);
      if (within !== block) lines.push([]);
      block = within;
      lines.at(-1)!.push(node);
    } else if (node.nodeName === "BR") block = null;
  }
  return lines;
}

function blockOf(node: Text): Element | null {
  let element = node.parentElement;
  while (element && inlineTags.has(element.localName)) element = element.parentElement;
  return element;
}

/** Where a match is on the page. */
export function rangeOf({ nodes }: DrawnText, { start, end }: Mark): Range {
  const first = nodes.findLast(({ at }) => at <= start)!;
  const last = nodes.findLast(({ at }) => at < end)!;
  const range = document.createRange();
  range.setStart(first.node, start - first.at);
  range.setEnd(last.node, end - last.at);
  return range;
}
