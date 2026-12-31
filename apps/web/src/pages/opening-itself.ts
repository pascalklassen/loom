// What was just put into a text and is set up in a panel, such as a Date: it opens that panel
// as it is drawn.

import type { Node } from "@tiptap/pm/model";

const toOpen = new WeakSet<Node>();

export function openingItself(node: Node): Node {
  toOpen.add(node);
  return node;
}

/** Whether this one does, asked once. */
export const opensItself = (node: Node): boolean => toOpen.delete(node);
