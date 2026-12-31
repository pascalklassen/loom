// Blocks from words that were typed as plain text, outside a Page: a line is a paragraph,
// as it is when such words are pasted into one, and an address is a link.

import { webAddress, type SentAttachment } from "@loom/contract";
import type { Node } from "@tiptap/pm/model";
import { pageSchema } from "./format.ts";

/** A paragraph for each line that says something. */
export const linesAsBlocks = (words: string): Node[] =>
  words
    .split(/\r\n?|\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line !== "")
    .map((line) => pageSchema.node("paragraph", null, linked(line)));

/** The block that shows a file: a picture where its pixels are known. */
export function fileAsBlock({ width, height, ...file }: SentAttachment): Node {
  const isPicture = width !== undefined && height !== undefined;
  const block = isPicture
    ? pageSchema.node("picture", { ...file, width, height })
    : pageSchema.node("file", file);
  block.check();
  return block;
}

/** The words of a line, in which each address leads to its website. */
function linked(line: string): Node[] {
  return line.split(/(https?:\/\/\S+)/i).flatMap((part, index) => {
    if (index % 2 === 0) return part === "" ? [] : [pageSchema.text(part)];
    const address = withoutEnd(part);
    const href = webAddress(address);
    if (href === null) return [pageSchema.text(part)];
    const rest = part.slice(address.length);
    const link = pageSchema.text(address, [pageSchema.mark("link", { href })]);
    return rest === "" ? [link] : [link, pageSchema.text(rest)];
  });
}

/** An address without what ends the sentence or closes the bracket it stands in. */
export function withoutEnd(address: string): string {
  const shorter = address.replace(/[.,;:!?'"“”‘’«»…*>\]]+$/, "");
  const [open, close] = ["(", ")"].map((sign) => shorter.split(sign).length);
  const cut = shorter.endsWith(")") && close! > open! ? shorter.slice(0, -1) : shorter;
  return cut === address ? address : withoutEnd(cut);
}
