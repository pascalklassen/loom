// A Page's text as it is written out for someone who reads it without Loom
// (apps/server/src/export). What only Loom can open becomes what a file can hold: a
// link leads to another file or is words, a picture shows from a file beside it. An
// agent's Markdown (markdown.ts) keeps Loom's own addresses instead.
//
// On an entry of its own: no window needs it.

import type { LinkTarget } from "@loom/contract";
import type { JSONContent } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import {
  attachmentOf,
  sizeInWords,
  type FileAttrs,
  type PictureAttrs,
} from "./attachment-blocks.ts";
import { linkTargetOf } from "./links.ts";
import { textMarkdown } from "./markdown.ts";

/** Words, and where they lead: an address as Markdown has it, or null for words alone. */
export interface Leading {
  text: string;
  address: string | null;
}

/** What becomes of what a text only refers to. */
export interface WrittenOut {
  link(to: LinkTarget, words: string | null): Leading;
  /** Where the file of an Attachment is, or null when Loom doesn't have it. */
  attachment(file: FileAttrs): string | null;
}

export type Block = JSONContent;
type Marks = NonNullable<JSONContent["marks"]>;

/** Words that lead somewhere, or don't. Two links beside each other stay two. */
const leading = ({ text, address }: Leading, marks: Marks = []): Block => ({
  type: "text",
  text,
  marks:
    address === null
      ? marks
      : [...marks, { type: "link", attrs: { href: address, apart: Symbol("link") } }],
});

/** The blocks of a text. A View (#92) is one more case here: the table of its rows, by `tableOf`. */
export function writtenOut(doc: Node, how: WrittenOut): Block[] {
  const written = (node: Node): Block[] => {
    const file = attachmentOf(node);
    if (file) return attachmentWritten(node.type.name, file, how.attachment(file));
    const to = linkTargetOf(node);
    if (to) {
      const words = (node.attrs["words"] as string | null | undefined) ?? null;
      return [leading(how.link(to, words), marksOf(node))];
    }
    const { content: _, ...own } = node.toJSON() as JSONContent;
    // The title is the one heading of the first level.
    if (node.type.name === "heading") {
      own.attrs = { ...own.attrs, level: (node.attrs["level"] as number) + 1 };
    }
    return [node.isLeaf ? own : { ...own, content: node.children.flatMap(written) }];
  };
  return doc.children.flatMap(written);
}

const marksOf = (node: Node): Marks => node.marks.map((mark) => mark.toJSON() as Marks[number]);

function attachmentWritten(kind: string, file: FileAttrs, address: string | null): Block[] {
  const { caption = "" } = file as Partial<PictureAttrs>;
  // Many readers of Markdown don't show what a picture says of itself.
  const under = caption ? [paragraph(italic(caption))] : [];
  if (address === null) return [paragraph(italic(`${file.name} is missing from Loom.`)), ...under];
  if (kind === "picture") return [{ type: "picture", attrs: { ...file, address } }, ...under];
  const size: Block = { type: "text", text: ` (${sizeInWords(file.size)})` };
  return [paragraph(leading({ text: file.name, address }), size)];
}

const italic = (text: string): Block => ({ type: "text", text, marks: [{ type: "italic" }] });
const paragraph = (...content: Block[]): Block => ({ type: "paragraph", content });
/** Nothing at all is no text, which the editor's code can't hold. */
const inParagraph = (parts: readonly Leading[]): Block =>
  paragraph(...parts.filter(({ text }) => text !== "").map((part) => leading(part)));

export const title = (text: string, level = 1): Block => ({
  type: "heading",
  attrs: { level },
  content: [{ type: "text", text }],
});

export const lineOf = (...parts: (Leading | string)[]): Block =>
  inParagraph(parts.map((part) => (typeof part === "string" ? words(part) : part)));

export const words = (text: string): Leading => ({ text, address: null });

/** "- **Author:** Le Guin", a line for each. */
export const listOf = (facts: readonly { name: string; value: readonly Leading[] }[]): Block => ({
  type: "bulletList",
  content: facts.map(({ name, value }) => ({
    type: "listItem",
    content: [
      paragraph(
        { type: "text", text: `${name}:`, marks: [{ type: "bold" }] },
        { type: "text", text: " " },
        ...value.filter(({ text }) => text !== "").map((part) => leading(part)),
      ),
    ],
  })),
});

/** A table with the names of its columns, then its rows; each cell is a line of parts. */
export const tableOf = (
  names: readonly string[],
  rows: Iterable<readonly (readonly Leading[])[]>,
): Block => ({
  type: "table",
  content: [
    row(
      "tableHeader",
      names.map((name) => [words(name)]),
    ),
    ...Array.from(rows, (cells) => row("tableCell", cells)),
  ],
});
const row = (kind: string, cells: readonly (readonly Leading[])[]): Block => ({
  type: "tableRow",
  content: cells.map((parts) => ({ type: kind, content: [inParagraph(parts)] })),
});

export const markdownFile = (blocks: readonly Block[]): string => `${textMarkdown(blocks)}\n`;
