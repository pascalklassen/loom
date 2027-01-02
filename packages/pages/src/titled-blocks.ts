// What stands under a title in a Page's text, for whoever wants no more than that: under a
// heading all up to the next one as large, and a folding section or a tab as a whole.

import type { Node } from "@tiptap/pm/model";
import { leafWords } from "./leaf-words.ts";
import type { NameOf } from "./links.ts";
import { headingLevelOf } from "./section-blocks.ts";
import { tabIn } from "./tab-blocks.ts";

/** Some blocks beside each other, and the title they stand under. */
export interface TitledBlocks {
  title: string;
  blocks: Node[];
}

/** All of them in the text's order, each before those that are in it. */
export function titledBlocks(doc: Node, nameOf: NameOf): TitledBlocks[] {
  const wordsOf = (line: Node) =>
    line.children.map((each) => each.text ?? leafWords(each, nameOf)).join("");
  const found: TitledBlocks[] = [];
  const look = (parent: Node) => {
    for (const [index, node] of parent.children.entries()) {
      const level = node.isTextblock ? headingLevelOf(node) : null;
      const tab = tabIn(node);
      if (tab) found.push({ title: tab.title, blocks: [node] });
      else if (node.type.name === "fold") {
        found.push({ title: wordsOf(node.firstChild!), blocks: [node] });
      } else if (level !== null && node.type.name === "heading") {
        const rest = parent.children.slice(index + 1);
        const end = rest.findIndex(
          (each) => each.type.name === "heading" && headingLevelOf(each)! <= level,
        );
        const blocks = [node, ...(end === -1 ? rest : rest.slice(0, end))];
        found.push({ title: wordsOf(node), blocks });
      }
      if (!node.isTextblock) look(node);
    }
  };
  look(doc);
  return found;
}

/** Those with this title, whatever signs stand around its words: an agent may say “## Beds”. */
export function blocksUnder(all: readonly TitledBlocks[], title: string): TitledBlocks[] {
  const asked = letters(title);
  return all.filter((each) => letters(each.title) === asked);
}

const letters = (title: string): string => {
  const words = title.toLowerCase().replaceAll(/[^\p{L}\p{N}]+/gu, " ");
  // One may be no more than an emoji.
  return words.trim() || title.replaceAll(/\s+/g, "");
};
