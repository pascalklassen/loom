// What blocks are as a Page of their own: its title and its text.

import { Fragment, type Node } from "@tiptap/pm/model";
import { fitsInBox, isBox } from "./blocks.ts";

/** A longer first line is a paragraph, which no title should be. */
const longestTitle = 200;
/** How much of it is the title then. */
const titleFrom = 60;

/**
 * Blocks as a Page: their first line is its title, and what is left its text. A line that
 * a title can't hold, with a link in it say, or as long as a paragraph, stays in the text
 * too, and its first words are the title.
 */
export function asPage(blocks: readonly Node[]): { title: string; text: Node[] } {
  const [first, ...others] = blocks;
  const cut = first && withoutFirstLine(first);
  if (!cut) return { title: "", text: filled(blocks) };
  const { line, left } = cut;
  const rest = [...left, ...others];
  const words = wordsIn(line);
  if (words === "" && rest.length > 0) return asPage(rest);
  if (isPlain(line) && words.length <= longestTitle)
    return { title: words, text: filled(rest, line) };
  return { title: shortened(words), text: [...blocks] };
}

/** The line a block starts with, and the block without it; null for one without lines, such as a table, and for code. */
function withoutFirstLine(block: Node): { line: Node; left: Node[] } | null {
  if (block.isTextblock) return block.type.spec.code ? null : { line: block, left: [] };
  const [first, ...rest] = block.children;
  if (block.type.isInGroup("list")) {
    const [line, ...inside] = first!.children;
    const items = rest.length > 0 ? [block.copy(Fragment.from(rest))] : [];
    return { line: line!, left: [...inside, ...items] };
  }
  if (block.type.name === "fold") return { line: first!, left: rest };
  if (!isBox(block)) return null;
  // It may start with a list.
  const { line, left } = withoutFirstLine(first!)!;
  const inside = [...left, ...rest];
  if (!inside.every(fitsInBox)) return { line, left: inside };
  return { line, left: inside.length > 0 ? [block.copy(Fragment.from(inside))] : [] };
}

/** Whether a line is words alone, whatever their look: a title has none. */
const isPlain = (line: Node): boolean =>
  line.children.every(
    (each) => each.isText && !each.marks.some(({ type }) => type.name === "link"),
  );

const wordsIn = (line: Node): string =>
  line
    .textBetween(0, line.content.size, " ", (leaf) => leaf.type.spec.leafText?.(leaf) || " ")
    .replaceAll(/\s+/g, " ")
    .trim();

/** The first of the words, whole ones where that leaves enough. */
function shortened(words: string): string {
  if (words.length <= titleFrom) return words;
  const cut = words.slice(0, titleFrom + 1);
  const end = cut.lastIndexOf(" ");
  return `${cut.slice(0, end > titleFrom / 2 ? end : titleFrom)}…`;
}

/** A text has at least one line. */
const filled = (blocks: readonly Node[], like?: Node): Node[] =>
  blocks.length > 0 || !like ? [...blocks] : [like.type.schema.nodes["paragraph"]!.create()];
