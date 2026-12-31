// A Custom block in a Page's text (set-up-block.ts): only which one, by its Page's id. Its code
// is that Page's own, so wherever it stands it is the same block, and changes with it.

import type { Node } from "@tiptap/pm/model";
import { allIn, asHtml, setUpBlock } from "./set-up-block.ts";

const [name, mark] = ["customBlock", "custom-block"];

export interface CustomBlockAttrs {
  /** The Page that holds its code. */
  block: string;
}

export const CustomBlockInText = setUpBlock({
  name,
  called: "a Custom block",
  mark,
  about: "block",
  settings: { shape: {} },
  plain: {},
});

/** What its element says of it, to be read back from a copy. */
export const customBlockAsHtml = (node: Node): Record<string, string> =>
  asHtml(node, mark, "block");

/** The Custom block a node of the text is, if it is one. */
export const customBlockIn = (node: Node | null | undefined): CustomBlockAttrs | null =>
  node?.type.name === name ? (node.attrs as CustomBlockAttrs) : null;

/** Every Custom block in a text, from top to bottom. */
export const customBlocksIn = (doc: Node): CustomBlockAttrs[] => allIn(doc, customBlockIn);
