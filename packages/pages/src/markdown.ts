// A Page's text as Markdown, which is how an agent reads it and writes it. Each
// kind of block says how it is written and read (`renderMarkdown` and
// `parseMarkdown` in Tiptap's extensions), so a new one comes along by itself if
// it does. Markdown a Page has no block for keeps its words. On an entry of its
// own: no window needs it.

import { Extension, type Extensions, type JSONContent } from "@tiptap/core";
import { MarkdownManager } from "@tiptap/markdown";
import { Fragment, type Node, type NodeType } from "@tiptap/pm/model";
import {
  pictureWidths,
  wordsOfAttachment,
  type FileAttrs,
  type PictureAttrs,
  type PictureWidth,
} from "./attachment-blocks.ts";
import { pageBlocks } from "./blocks.ts";
import { pageSchema } from "./format.ts";

/** Between two blocks; a paragraph without words is nothing between two of these. */
const between = "\n\n";

const line = (text: string): JSONContent => ({
  type: "paragraph",
  content: [{ type: "text", text }],
});
const linesOf = (text: string) => text.replace(/\n+$/, "").split("\n").map(line);

/**
 * What stands for a sign of Markdown's that no block or mark of a Page answers to,
 * asked after all of those: the words of it, which would be dropped otherwise.
 */
const asWords = (
  [
    ["def", ({ raw = "" }) => linesOf(raw)],
    ["codespan", ({ text = "" }) => ({ type: "text", text })],
    ["image", ({ raw = "" }) => ({ type: "text", text: raw })],
    ["br", () => ({ type: "text", text: "\n" })],
  ] satisfies [string, (token: { raw?: string; text?: string }) => JSONContent | JSONContent[]][]
).map(([token, parseMarkdown]) =>
  Extension.create({
    name: `${token}-as-words`,
    priority: 0,
    markdownTokenName: token,
    parseMarkdown,
  }),
);

/** A paragraph's first signs that would make it a heading, a list or a line. */
const startsBlock = /^( {0,3})(?:([-+]|#{1,6})(?=\s|$)|(-{3,})\s*$|(\d{1,9})([.)])(?=\s|$))/;

/** The same words, so written that they stay a paragraph; far from the edge they would be code. */
const asParagraph = (text: string): string =>
  text
    .replace(startsBlock, (_all, space, sign, rule, number, dot) =>
      number === undefined ? `${space}\\${sign ?? rule}` : `${space}${number}\\${dot}`,
    )
    .replace(/^(?: (?= {3})|\t)/, "&nbsp;");

/** How some blocks are written and read differs from how Tiptap has it. */
const forPages: Record<string, (block: Extensions[number]) => Extensions[number]> = {
  paragraph: (block) =>
    block.extend({
      renderMarkdown(node, helpers, context) {
        return asParagraph(this.parent?.(node, helpers, context) ?? "");
      },
    }),
  table: apartInItem,
  horizontalRule: apartInItem,
  orderedList: (block) => {
    const tokenizer = block.config.markdownTokenizer;
    return block.extend({
      // Tiptap leaves a space before what is under an item's line, in code say.
      markdownTokenizer: tokenizer && {
        ...tokenizer,
        tokenize: (text, tokens, lexer) =>
          tokenizer.tokenize(text, tokens, {
            ...lexer,
            blockTokens: (inside) =>
              lexer.blockTokens(
                /\n(?![ \n]|$)/.test(inside) ? inside : inside.replaceAll("\n ", "\n"),
              ),
          }),
      },
    });
  },
};

/** Right under an item's line it would be more of it, so an empty line comes first. */
function apartInItem(block: Extensions[number]): Extensions[number] {
  return block.extend({
    renderMarkdown(node, helpers, context) {
      const text = this.parent?.(node, helpers, context) ?? "";
      return context.parentType?.endsWith("Item") ? `\n${text}` : text;
    },
  });
}

const markdown = new MarkdownManager({
  extensions: [...pageBlocks.map((block) => forPages[block.name]?.(block) ?? block), ...asWords],
});

// An address without a sign stays words, as the Page it was read from has it.
markdown.instance.use({ tokenizer: { url: () => undefined } });

/** Each of these blocks as Markdown. */
export const blocksMarkdown = (blocks: readonly Node[]): string[] =>
  blocks.map((block) => {
    const text = markdown.serialize({ type: "doc", content: [block.toJSON()] });
    return text.replaceAll(/^\n+|\n+$/g, "");
  });

/** What a Page says, without its title. */
export function pageMarkdown(doc: Node): string {
  return blocksMarkdown(doc.children)
    .join(between)
    .replaceAll(/^\n+|\n+$/g, "");
}

/** The blocks Markdown makes, all of which a Page can hold. */
export function readMarkdown(text: string): Node[] {
  const { content = [] } = markdown.parse(text.toWellFormed().replaceAll(/\r\n?/g, "\n"));
  return content.flatMap((block) => read(block, false)).flatMap(asBlocks);
}

/** An Attachment that is about to stand in a Page: with `width` and `height` it is a picture. */
export type NewAttachment = FileAttrs & Partial<Pick<PictureAttrs, "width" | "height">>;

/** What a picture's line says once it stands in a Page (attachment-blocks.ts): it needs nothing more. */
const isWhole = (source: string, title: string) =>
  source.startsWith("/attachments/") && /^\d+×\d+, \w+, \d+ bytes$/.test(title);

/** A line that is a picture and nothing else. No path is so long that it needs more than this. */
const pictureLine =
  /^([ \t]*)!\[((?:\\.|[^\\\]])*)\]\([ \t]*(?:<([^<>]*)>|(\S.*?))(?:[ \t]+"([^"]*)")?[ \t]*\)[ \t]*$/;
const longestLine = 5000;

/**
 * An agent's Markdown with each line `![caption](source)` as a Page writes such a
 * line, once `bring` has the picture, or a file of any other kind, from its source.
 * The line may say how wide a picture stands: `![caption](source "medium")`. What is
 * in code, or among words, stays as it is.
 */
export async function withAttachments(
  text: string,
  bring: (source: string) => Promise<NewAttachment>,
): Promise<string> {
  const lines = text.split(/\r\n?|\n/);
  let fence: string | null = null;
  for (const [at, whole] of lines.entries()) {
    const mark = /^[ \t]*(`{3,}|~{3,})/.exec(whole)?.[1];
    if (mark && fence === null) fence = mark;
    else if (mark?.startsWith(fence!) && whole.trim() === mark) fence = null;
    if (mark || fence !== null || whole.length > longestLine) continue;
    const [, indent = "", caption = "", quoted, bare, title = ""] = pictureLine.exec(whole) ?? [];
    const source = quoted ?? bare;
    if (source === undefined || isWhole(source, title)) continue;
    const { width, height, ...file } = await bring(source);
    const shown = pictureWidths.find((each) => each === title.trim()) ?? "full";
    lines[at] = `${indent}${lineOf(file, { width, height, shown, caption })}`;
  }
  return lines.join("\n");
}

function lineOf(
  file: FileAttrs,
  {
    width,
    height,
    shown,
    caption,
  }: {
    width?: number | undefined;
    height?: number | undefined;
    shown: PictureWidth;
    caption: string;
  },
): string {
  const words = caption.replace(/\\([\\[\]])/g, "$1");
  const isPicture = width !== undefined && height !== undefined;
  const block = isPicture
    ? pageSchema.node("picture", { ...file, width, height, shown, caption: words })
    : pageSchema.node("file", file);
  return blocksMarkdown([block])[0]!;
}

/** What was parsed as a Page holds it; what doesn't fit where it stands goes on without its frame. */
function read({ type = "", text, attrs, marks = [], content = [] }: JSONContent, inCode: boolean) {
  if (type === "text") {
    // A line of Markdown that goes on in the next one is one line of text.
    const words = inCode ? text : text?.replaceAll(/ *\n */g, " ");
    return words ? [pageSchema.text(words, marks.flatMap(readMark))] : [];
  }
  const kind = pageSchema.nodes[type];
  const inside: Node[] = content.flatMap((each) => read(each, Boolean(kind?.spec.code)));
  if (!kind) return inside;
  const fitting = kind.inlineContent
    ? inside.flatMap((node) => (node.isInline ? [node] : wordsIn(node)))
    : inside.flatMap((node) => (node.isInline ? [paragraph(node)] : [node]));
  // A quote, a callout and a cell hold lines alone.
  const node = made(kind, attrs, fitting) ?? made(kind, attrs, fitting.flatMap(asLines));
  return node ? [node] : inside;
}

function made(kind: NodeType, attrs: JSONContent["attrs"], content: Node[]): Node | null {
  try {
    const node = kind.createAndFill(attrs, content);
    node?.check();
    return node;
  } catch {
    // An attribute a Page doesn't take, for one.
    return null;
  }
}

/** The words of a block, each of its lines a paragraph. */
function asLines(node: Node): Node[] {
  const attachment = wordsOfAttachment(node);
  if (attachment) return attachment.split("\n").map((words) => paragraph(pageSchema.text(words)));
  if (!node.isTextblock) return node.children.flatMap(asLines);
  if (!node.type.spec.code) return [paragraph(...node.children)];
  return node.textContent
    .split("\n")
    .map((text) => paragraph(...(text ? [pageSchema.text(text)] : [])));
}

function readMark({ type, attrs }: NonNullable<JSONContent["marks"]>[number]) {
  try {
    const mark = pageSchema.mark(type, attrs);
    paragraph(pageSchema.text("x", [mark])).check();
    return [mark];
  } catch {
    return [];
  }
}

const paragraph = (...inline: Node[]): Node => pageSchema.node("paragraph", null, inline);
const wordsIn = ({ textContent }: Node): Node[] =>
  textContent ? [pageSchema.text(textContent)] : [];

/** As a Page's text holds it by itself: a table's row without its table becomes its words. */
function asBlocks(node: Node): Node[] {
  if (node.isInline) return [paragraph(node)];
  if (pageSchema.topNodeType.contentMatch.matchType(node.type)) return [node];
  return node.children.length > 0 ? node.children.flatMap(asBlocks) : [paragraph()];
}

/** A text of these blocks; an empty one has one empty line, as a new Page does. */
export const docOf = (blocks: readonly Node[]): Node =>
  pageSchema.node("doc", null, Fragment.from(blocks.length > 0 ? [...blocks] : [paragraph()]));
