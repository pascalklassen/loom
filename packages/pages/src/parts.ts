// The parts of a Page's text that links lead to: single blocks. The text knows nothing of
// them. Each is kept beside it as where the block stands and what it says, and follows the
// block through every change (docs/adr/0024-links-to-a-block-are-kept-beside-the-text.md).

import { mostWordsOfPart, type PartPlace } from "@loom/contract";
import type { Node } from "@tiptap/pm/model";
import type { Mappable } from "@tiptap/pm/transform";
import { wordsOfAttachment } from "./attachment-blocks.ts";
import { pageText } from "./format.ts";
import { equationIn } from "./equations.ts";
import type { NameOf } from "./links.ts";

/** What a link to this block says: its first line that says something, cut where that is long. */
export function wordsOfPart(block: Node, nameOf: NameOf): string {
  const text = wordsOfAttachment(block) || equationIn(block) || pageText(block, nameOf);
  const lines = text.split("\n");
  const line = lines.map((each) => each.replaceAll(/\s+/g, " ").trim()).find((each) => each !== "");
  const letters = [...(line ?? "")];
  if (letters.join("").length <= mostWordsOfPart) return letters.join("");
  let cut = "";
  for (const letter of letters) {
    if (cut.length + letter.length >= mostWordsOfPart) break;
    cut += letter;
  }
  return `${cut.trimEnd()}…`;
}

/** The block that starts at `at`, if one does. */
export function blockAt(doc: Node, at: number): Node | null {
  if (at < 0 || at >= doc.content.size) return null;
  const block = doc.resolve(at).nodeAfter;
  return block?.isBlock ? block : null;
}

/**
 * Where the block is that stood at `at` and said these words: there, or else the nearest one
 * that says the same. Null when none does; one without words is only ever where it was.
 */
export function findPart(doc: Node, { at, words }: PartPlace, nameOf: NameOf): number | null {
  const there = blockAt(doc, at);
  if (there && wordsOfPart(there, nameOf) === words) return at;
  if (words === "") return null;
  let nearest: number | null = null;
  doc.descendants((node, pos) => {
    if (!node.isBlock) return false;
    const isNearer = nearest === null || Math.abs(pos - at) < Math.abs(nearest - at);
    if (isNearer && wordsOfPart(node, nameOf) === words) nearest = pos;
    return !node.isTextblock;
  });
  return nearest;
}

/**
 * Where the block is after a change, which `mapping` tells of, and what it says now. One that
 * was moved, or turned into another kind, is found by its words, and so is one whose words
 * went on into the next line. Null when it is gone.
 */
export function followPart(
  doc: Node,
  { at, words }: PartPlace,
  mapping: Pick<Mappable, "mapResult">,
  nameOf: NameOf,
): PartPlace | null {
  const { pos, deletedAfter } = mapping.mapResult(at, 1);
  const block = blockAt(doc, pos);
  const says = block && wordsOfPart(block, nameOf);
  if (says === words || (says && !deletedAfter)) return { at: pos, words: says };
  const elsewhere = findPart(doc, { at: pos, words }, nameOf);
  if (elsewhere !== null) return { at: elsewhere, words };
  // Emptied, it is still the block it was.
  return says === null || deletedAfter ? null : { at: pos, words: says };
}
