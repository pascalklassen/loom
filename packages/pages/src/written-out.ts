// A Page's text as it is written out for someone who reads it without Loom
// (apps/server/src/export). What only Loom can open becomes what a file can hold: a
// link leads to another file or is words, a picture shows from a file beside it. An
// agent's Markdown (markdown.ts) keeps Loom's own addresses instead.
//
// On an entry of its own: no window needs it.

import { emojiIn, webAddress, type LinkTarget, type LinesSaid } from "@loom/contract";
import { dateInWords } from "@loom/databases";
import type { JSONContent } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import {
  attachmentOf,
  sizeInWords,
  type FileAttrs,
  type PictureAttrs,
} from "./attachment-blocks.ts";
import { dateValueIn } from "./dates-in-text.ts";
import { embedIn } from "./embed-block.ts";
import { leafWords } from "./leaf-words.ts";
import { saysBreak } from "./line-break.ts";
import { linkTargetOf } from "./links.ts";
import { isLookOfWords } from "./looking-words.ts";
import { textMarkdown } from "./markdown.ts";
import { customBlockIn } from "./custom-block-in-text.ts";
import { newRowIn } from "./new-row-block.ts";
import { isCard } from "./card-block.ts";
import { headingLevelOf, lookOf, syncedIdOf } from "./section-blocks.ts";
import { tabIn, tabInWords } from "./tab-blocks.ts";
import { viewIn, type ViewAttrs } from "./view-block.ts";

/** Words, and where they lead: an address as Markdown has it, or null for words alone. */
export interface Leading {
  text: string;
  address: string | null;
}

/** What becomes of what a text only refers to. */
export interface WrittenOut {
  link(to: LinkTarget, words: LinesSaid | null): Leading;
  /** Where the file of an Attachment is, or null when Loom doesn't have it. */
  attachment(file: FileAttrs): string | null;
  /** What stands for a View of a Database. */
  view(view: ViewAttrs): Block[];
}

export type Block = JSONContent;
type Marks = NonNullable<JSONContent["marks"]>;

/** Words that lead somewhere, or don't. Two links beside each other stay two. */
const leading = ({ text, address }: Leading, marks: Marks = []): Block[] =>
  address === null ? wordsWritten(text, marks) : [linkWritten(text, address, marks)];
const linkWritten = (text: string, address: string, marks: Marks): Block => ({
  type: "text",
  text,
  marks: [...marks, { type: "link", attrs: { href: address, apart: Symbol("link") } }],
});

/** An address among words, without the signs that go on after it. */
const addressInWords = /(?<![\p{L}\p{N}])https?:\/\/[^\s<>]+/giu;
function addressOf(found: string): string {
  const address = found.replace(/[?!.,:;*_~'"’”»…]+$/, "");
  const opened = address.split("(").length;
  // "(see https://example.com/a_(b))": the last one closes what stands before the address.
  return address.endsWith(")") && address.split(")").length > opened
    ? addressOf(address.slice(0, -1))
    : address;
}

/**
 * Words alone. A web address among them is a link to itself: readers of Markdown make
 * one of it anyway, and take what keeps its signs from meaning anything as part of it.
 */
function wordsWritten(text: string, marks: Marks = []): Block[] {
  const blocks: Block[] = [];
  let at = 0;
  const words = (until: number) => {
    if (until > at) blocks.push({ type: "text", text: text.slice(at, until), marks });
  };
  for (const { 0: found, index } of text.matchAll(addressInWords)) {
    const shown = addressOf(found);
    const address = webAddress(shown);
    if (address === null) continue;
    words(index);
    blocks.push(linkWritten(shown, address, marks));
    at = index + shown.length;
  }
  words(text.length);
  return blocks;
}

/** The blocks of a text. */
export function writtenOut(doc: Node, how: WrittenOut): Block[] {
  const written = (node: Node, inCode: boolean): Block[] => {
    const file = attachmentOf(node);
    if (file) return attachmentWritten(node.type.name, file, how.attachment(file));
    const view = viewIn(node);
    if (view) return how.view(view);
    // It is there to be pressed, which a file can't be.
    if (newRowIn(node)) return [];
    const custom = customBlockIn(node);
    // Its file has the code.
    if (custom) return [inParagraph([how.link({ kind: "page", id: custom.block }, null)])];
    const website = embedIn(node);
    if (website) return [inParagraph([{ text: website.address, address: website.address }])];
    const to = linkTargetOf(node);
    if (to) {
      const words = (node.attrs["words"] as LinesSaid | null | undefined) ?? null;
      return leading(how.link(to, words), marksOf(node));
    }
    const date = dateValueIn(node);
    if (date !== null) return [{ type: "text", text: dateInWords(date), marks: marksOf(node) }];
    if (
      node.isText &&
      !inCode &&
      !node.marks.some(({ type }) => /^(?:link|code)$/.test(type.name))
    ) {
      return wordsWritten(node.text!, marksOf(node));
    }
    const { content: _, ...own } = node.toJSON() as JSONContent;
    if (own.marks) own.marks = marksOf(node);
    if (node.type.name === "heading") {
      own.attrs = { ...own.attrs, level: oneBelow(headingLevelOf(node)) };
    }
    if (node.isLeaf) return [own];
    // Markdown has none, so they stand one under the other.
    if (node.type.name === "columns") {
      return node.children.flatMap((column) =>
        column.children.flatMap((block) => written(block, false)),
      );
    }
    // Nor has it tabs: each is its name, and under that what is in it.
    if (node.type.name === "tabs") {
      return node.children.flatMap((tab) => {
        const name = tabInWords(tabIn(tab)!);
        return [
          ...(name ? [boldLine(name)] : []),
          ...tab.children.flatMap((block) => written(block, false)),
        ];
      });
    }
    // How it looks isn't written out, nor where else it stands.
    if (lookOf(node) !== null || syncedIdOf(node) !== null || isCard(node))
      return node.children.flatMap((block) => written(block, false));
    if (node.type.name === "foldTitle") return [titleWritten(node, how)];
    // Only Loom can draw an icon of its own, and a callout without one is a quote.
    if (node.type.name === "callout" && emojiIn(node.attrs["icon"] as string) === null) {
      own.type = "blockquote";
      delete own.attrs;
    }
    const within = Boolean(node.type.spec.code);
    return [{ ...own, content: node.children.flatMap((inside) => written(inside, within)) }];
  };
  return doc.children.flatMap((block) => written(block, false));
}

/** The Page's title is the one heading of the first level, so its text's start under that. */
const oneBelow = (level: number | null): number | null => level && level + 1;

/** A section's title is HTML for readers of Markdown, where a sign for bold would show: so it is words alone. */
const titleWritten = (title: Node, how: WrittenOut): Block => ({
  type: title.type.name,
  attrs: { plain: true, level: oneBelow(headingLevelOf(title)) },
  content: title.children.map((node): Block =>
    saysBreak(node)
      ? (node.toJSON() as Block)
      : {
          type: "text",
          text: node.text ?? leafWords(node, (to, said = null) => how.link(to, said).text),
        },
  ),
});

/** How words look by a look of their Page's isn't written out. */
const marksOf = (node: Node): Marks =>
  node.marks.map((mark) => mark.toJSON() as Marks[number]).filter((mark) => !isLookOfWords(mark));

function attachmentWritten(kind: string, file: FileAttrs, address: string | null): Block[] {
  const { caption = "" } = file as Partial<PictureAttrs>;
  // Many readers of Markdown don't show what a picture says of itself.
  const under = caption ? [paragraph(...italic(caption))] : [];
  if (address === null)
    return [paragraph(...italic(`${file.name} is missing from Loom.`)), ...under];
  if (kind === "picture") return [{ type: "picture", attrs: { ...file, address } }, ...under];
  const size: Block = { type: "text", text: ` (${sizeInWords(file.size)})` };
  return [paragraph(...leading({ text: file.name, address }), size)];
}

/** A Page's cover, over its title; nothing where Loom doesn't have it any more. */
export const coverWritten = (
  { id, name }: Pick<FileAttrs, "id" | "name">,
  address: string | null,
): Block[] => {
  if (address === null) return [];
  const attrs = { id, name, size: 0, width: 0, height: 0, shown: "full", caption: "" };
  return [{ type: "picture", attrs: { ...attrs, address } }];
};

const italic = (text: string): Block[] => wordsWritten(text, [{ type: "italic" }]);
const paragraph = (...content: Block[]): Block => ({ type: "paragraph", content });
const boldLine = (text: string): Block => paragraph(...wordsWritten(text, [{ type: "bold" }]));
const inParagraph = (parts: readonly Leading[]): Block =>
  paragraph(...parts.flatMap((part) => leading(part)));

export const title = (text: string, level = 1): Block => ({
  type: "heading",
  attrs: { level },
  content: wordsWritten(text),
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
        ...value.flatMap((part) => leading(part)),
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

export const markdownFile = (blocks: readonly Block[]): string =>
  `${textMarkdown(readable(blocks))}\n`;

/** So put that every reader of Markdown takes the blocks for what they are. */
function readable(blocks: readonly Block[]): Block[] {
  let before: Block | null = null;
  return blocks.map((block) => {
    if (!block.content?.length) {
      // An empty line of the Page isn't written.
      if (block.type !== "paragraph") before = block;
      return block;
    }
    const own = { ...block, content: marksEndingWell(readable(block.content)) };
    // A numbered list right after another would go on with its numbers, but for another sign.
    if (own.type === "orderedList" && before?.type === "orderedList") {
      own.attrs = { ...own.attrs, apart: !before.attrs?.["apart"] };
    }
    before = own;
    return own;
  });
}

const isSign = (letter: string | undefined) => /^[\p{P}\p{S}]$/u.test(letter ?? "");
const isLetter = (letter: string | undefined) => /^[^\s\p{P}\p{S}]$/u.test(letter ?? "");
const hasMark = ({ marks }: Block, type: string) => marks?.some((mark) => mark.type === type);
/** A link and code begin and end with signs of their own. */
const plain = (block: Block | undefined) =>
  block?.type === "text" && !hasMark(block, "code") && !hasMark(block, "link");

/**
 * Bold that ends between a sign and a letter, as in "**Note:**text", isn't read as bold;
 * nor is it when it starts there. So the sign is left out of it.
 */
function marksEndingWell(line: Block[]): Block[] {
  for (const type of ["bold", "italic", "strike"]) {
    line = line.flatMap((block, index): Block[] => {
      const [before, after] = [line[index - 1], line[index + 1]];
      if (!hasMark(block, type) || !plain(block)) return [block];
      const letters = [...block.text!];
      const free = (beside: Block | undefined, at: number) =>
        plain(beside) && !hasMark(beside!, type) && isLetter([...beside!.text!].at(at));
      const start = isSign(letters[0]) && free(before, -1) ? 1 : 0;
      const end = letters.length > start && isSign(letters.at(-1)) && free(after, 0) ? 1 : 0;
      const until = letters.length - end;
      const without = block.marks!.filter((mark) => mark.type !== type);
      return [
        { ...block, text: letters.slice(0, start).join(""), marks: without },
        { ...block, text: letters.slice(start, until).join("") },
        { ...block, text: letters.slice(until).join(""), marks: without },
      ].filter(({ text }) => text !== "");
    });
  }
  return line;
}
