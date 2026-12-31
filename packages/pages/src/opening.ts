// What a feed shows of a Page: the blocks it begins with, up to about as much as one reads
// before the next Page. A list, a table and a long paragraph end where that is reached;
// any other block shows whole. A View, a button for new rows and a Custom block are left out:
// they are there to be used, not read.

import { Fragment, type Node } from "@tiptap/pm/model";
import { saysBreak } from "./line-break.ts";

const mostLetters = 700;
/** What a block takes besides its letters, so that many short lines end too. */
const forABlock = 40;
const forAPicture = 300;

const leftOut = new Set(["view", "newRow", "customBlock"]);
/** They may end after any of their parts. */
const inParts = new Set([
  "doc",
  "bulletList",
  "orderedList",
  "taskList",
  "listItem",
  "taskItem",
  "table",
]);

/** The beginning of the text as a document of its own, null where it says nothing. */
export function openingOf(doc: Node): { doc: Node | null; goesOn: boolean } {
  let left = mostLetters;
  let goesOn = false;
  const begin = (node: Node): Node | null => {
    if (leftOut.has(node.type.name) || left <= 0) {
      goesOn = true;
      return null;
    }
    if (inParts.has(node.type.name)) {
      const parts = node.children.flatMap((child) => begin(child) ?? []);
      return parts.length === 0 ? null : node.copy(Fragment.from(parts));
    }
    const had = left;
    left -= forABlock + (node.type.name === "picture" ? forAPicture : node.textContent.length);
    if (node.type.name !== "paragraph" || node.content.size <= had) return node;
    goesOn = true;
    return node.cut(0, endOfWord(node, had));
  };
  const opening = begin(doc);
  return { doc: opening && saysSomething(opening) ? opening : null, goesOn };
}

const saysSomething = (doc: Node): boolean => {
  let does = false;
  doc.descendants((node) => {
    does ||= node.isText || (node.isLeaf && !node.isTextblock && !saysBreak(node));
    return !does;
  });
  return does;
};

/** Where the last whole word before `most` ends. */
function endOfWord(paragraph: Node, most: number): number {
  const before = paragraph.textBetween(0, most, "", " ");
  const space = before.lastIndexOf(" ");
  return space > 0 ? space : most;
}
