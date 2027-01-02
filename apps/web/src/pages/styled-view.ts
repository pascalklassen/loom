// Blocks in a box, and words in a line, drawn by a look of their Page's own (lib/page-look.ts). It goes by the
// look's name alone, so it changes with the Page's style by itself.

import { lookOf, lookOfWords } from "@loom/pages";
import { boxName, boxStyle, noBoxStyle } from "@loom/ui/lib/page-look";
import type { MarkViewRenderer, NodeViewRenderer } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";

/** A callout that is all there is in a box doesn't look as the Page's others do. */
const calloutAsTheBox = Object.entries(noBoxStyle("callouts"));

function drawBy(dom: HTMLElement, look: string): void {
  dom.dataset["box"] = boxName({ look });
  for (const [name, value] of Object.entries(boxStyle({ look })))
    dom.style.setProperty(name, value);
}

export const lookingWordsView: MarkViewRenderer = ({ mark }) => {
  const dom = document.createElement("span");
  dom.className = "looking";
  drawBy(dom, lookOfWords(mark)!);
  return { dom, contentDOM: dom };
};

export const styledView: NodeViewRenderer = ({ node }) => {
  const dom = document.createElement("div");
  dom.className = "styled";
  dom.setAttribute("role", "group");
  const show = (now: Node) => {
    const look = lookOf(now)!;
    dom.setAttribute("aria-label", look);
    drawBy(dom, look);
    const alone = now.childCount === 1 ? now.firstChild!.type.name : undefined;
    if (alone === undefined) delete dom.dataset["alone"];
    else dom.dataset["alone"] = alone;
    for (const [name, value] of calloutAsTheBox) {
      if (alone === "callout") dom.style.setProperty(name, value);
      else dom.style.removeProperty(name);
    }
  };
  show(node);
  return {
    dom,
    contentDOM: dom,
    update(now) {
      if (now.type !== node.type) return false;
      show(now);
      return true;
    },
  };
};
