// Blocks in a box, drawn by a look of their Page's own (lib/page-look.ts). It goes by the
// look's name alone, so it changes with the Page's style by itself.

import { lookOf } from "@loom/pages";
import { boxStyle } from "@loom/ui/lib/page-look";
import type { NodeViewRenderer } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";

export const styledView: NodeViewRenderer = ({ node }) => {
  const dom = document.createElement("div");
  dom.className = "styled";
  dom.setAttribute("role", "group");
  const show = (now: Node) => {
    const look = lookOf(now)!;
    dom.setAttribute("aria-label", look);
    for (const [name, value] of Object.entries(boxStyle({ look }))) {
      dom.style.setProperty(name, value);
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
