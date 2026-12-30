// The words of a Page's text, by which two texts are compared.

import type { Node } from "@tiptap/pm/model";

/** Whether one is the other, changed: the same kind, with half of its words. */
export function isAlike(one: Node, other: Node): boolean {
  if (!one.sameMarkup(other) || one.isLeaf || one.inlineContent !== other.inlineContent) {
    return false;
  }
  // A section has one title: another one is that title, changed.
  if (one.type.name === "foldTitle") return true;
  const both = [one, other].map((node): string[] => textOf(node).match(aWord) ?? []);
  const [few = [], many = []] = both.toSorted((a, b) => a.length - b.length);
  if (few.length === 0) return true;
  const left = new Map<string, number>();
  for (const word of many) left.set(word, (left.get(word) ?? 0) + 1);
  const shared = few.filter((word) => {
    const count = left.get(word) ?? 0;
    left.set(word, count - 1);
    return count > 0;
  });
  return shared.length * 2 >= few.length;
}

const textOf = (node: Node) => node.textBetween(0, node.content.size, " ");
const aWord = /[\p{L}\p{N}]+/gu;
const aToken = /[\p{L}\p{N}]+|\s+|[^\p{L}\p{N}\s]/gu;

export const tokensOf = (text: string): string[] => text.match(aToken) ?? [];

/** The inline content in words, spaces and signs, and what isn't text as it is. */
export function wordsOf(block: Node): Node[] {
  return block.children.flatMap((node) =>
    node.isText
      ? [...node.text!.matchAll(aToken)].map(({ index, 0: word }) =>
          node.cut(index, index + word.length),
        )
      : [node],
  );
}
export const isSpace = (node: Node) => node.isText && node.text!.trim() === "";
