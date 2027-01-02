// A Page's text as Markdown, which is how an agent reads it and writes it. Each
// kind of block says how it is written and read (`renderMarkdown` and
// `parseMarkdown` in Tiptap's extensions), so a new one comes along by itself if
// it does. Markdown a Page has no block for keeps its words. On an entry of its
// own: no window needs it.

import {
  dateAddressOf,
  dateAt,
  linkAddressOf,
  linkTargetAt,
  pageAddressOf,
  type LinesSaid,
} from "@loom/contract";
import { dateInWords } from "@loom/databases";
import { Extension, type Extensions, type JSONContent } from "@tiptap/core";
import { MarkdownManager } from "@tiptap/markdown";
import { Fragment, Mark, type Node, type NodeType } from "@tiptap/pm/model";
import {
  pictureWidths,
  wordsOfAttachment,
  type FileAttrs,
  type PictureAttrs,
  type PictureWidth,
} from "./attachment-blocks.ts";
import { pageBlocks } from "./blocks.ts";
import { dateNode, dateValueIn, dateValueOf } from "./dates-in-text.ts";
import {
  equationIn,
  equationMarkdown,
  equationNode,
  equationOf,
  signsToEscape,
} from "./equations.ts";
import { embedIn } from "./embed-block.ts";
import { pageSchema } from "./format.ts";
import { Highlight, withSignsAsWords } from "./highlight.ts";
import { LineBreakAlone } from "./line-break.ts";
import { linkedBy, linkNode, linkTargetOf, type NameOf } from "./links.ts";
import { linesIn, pictureLinesIn } from "./picture-lines.ts";
import type { CustomBlockAttrs } from "./custom-block-in-text.ts";
import type { NewRowAttrs } from "./new-row-block.ts";
import { aboutIn } from "./set-up-steps.ts";
import { tabIn } from "./tab-blocks.ts";
import type { ViewAttrs } from "./view-block.ts";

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
    ["image", ({ raw = "" }) => ({ type: "text", text: raw })],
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
    .replaceAll(/^( {0,3})\$(?=\$)/gm, "$1\\$")
    .replace(/^(?: (?= {3})|\t)/, "&nbsp;");

/** How some blocks are written and read differs from how Tiptap has it. */
const forPages: Record<string, (block: Extensions[number]) => Extensions[number]> = {
  paragraph: (block) =>
    block.extend({
      renderMarkdown(node, helpers, context) {
        return asParagraph(this.parent?.(node, helpers, context) ?? "");
      },
    }),
  // The signs a heading ends with after a space are none of its words, for whoever reads it.
  heading: (block) =>
    block.extend({
      renderMarkdown(node, helpers, context) {
        const text = this.parent?.(node, helpers, context) ?? "";
        return text.replace(/(?<=\s)#+(?=\s*$)/, "\\$&");
      },
    }),
  blockquote: apartFromQuote,
  callout: apartFromQuote,
  // One of Loom's own, whatever its words are: what looks the same in all of them, the link does.
  link: (mark) =>
    mark.extend({
      parseMarkdown(token, helpers) {
        const own = ownAt(token["href"]);
        if (!own) return this.parent?.(token, helpers) ?? [];
        const [first, ...others] = helpers.parseInline(token.tokens ?? []);
        const marks = (first?.marks ?? []).filter(({ type }) =>
          others.every((words) => words.marks?.some((other) => other.type === type)),
        );
        return { type: "text", text: "Link", marks: [...marks, ownMark(addressIn(own)!)] };
      },
    }),
  // The languages of a View and of a button (below) are taken: code that is really in one
  // has a word more.
  codeBlock: (block) =>
    block.extend({
      renderMarkdown(node, helpers, context) {
        const text = this.parent?.(node, helpers, context) ?? "";
        const language = node.attrs?.["language"] as unknown;
        const isOwn = node.attrs?.["setUp"] === true;
        return typeof language === "string" && ownLanguages.has(language) && !isOwn
          ? text.replace(language, `${language} code`)
          : text;
      },
      parseMarkdown(token, helpers) {
        const code = this.parent?.(token, helpers);
        const type = ownLanguages.get((token["lang"] as string | undefined)?.trim() ?? "");
        return type ? { ...(code as JSONContent), type } : (code ?? []);
      },
    }),
  // One that is written out as a file of its own (written-out.ts) shows from there.
  picture: (block) =>
    block.extend({
      renderMarkdown(node, helpers, context) {
        const { address, caption, name } = node.attrs ?? {};
        if (typeof address !== "string") return this.parent?.(node, helpers, context) ?? "";
        const words = wordsMarkdown(String(caption || name)).replaceAll("\n", " ");
        return `![${words}](${address})`;
      },
    }),
  table: (block) => apartInItem(block, () => true),
  horizontalRule: (block) => apartInItem(block, () => true),
  orderedList: (block) => {
    const tokenizer = block.config.markdownTokenizer;
    // Right under words only a list that starts at 1 is one.
    return apartInItem(block, ({ attrs }) => (attrs?.["start"] ?? 1) !== 1).extend({
      renderMarkdown(node, helpers, context) {
        const text = this.parent?.(node, helpers, context) ?? "";
        // One that is written out stays apart from the one before it (written-out.ts).
        return node.attrs?.["apart"] ? text.replaceAll(/^(\w+)\. /gm, "$1) ") : text;
      },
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

/** Right under what is before it in an item it would be more of that, so an empty line comes first. */
function apartInItem(
  block: Extensions[number],
  when: (node: JSONContent, before: JSONContent | null | undefined) => boolean,
): Extensions[number] {
  return block.extend({
    renderMarkdown(node, helpers, context) {
      const text = this.parent?.(node, helpers, context) ?? "";
      const before = context.previousNode;
      // An outermost item without words has one already, and would end at a second.
      const wordless = context.level === 1 && context.index === 1 && !before?.content?.length;
      const apart = context.parentType?.endsWith("Item") && !wordless && when(node, before);
      return apart ? `\n${text}` : text;
    },
  });
}

/**
 * A View is a block of "code" in this language, with a line for each of its settings, and
 * a button for new rows and a Custom block one in the others. The first two name a Database
 * and its Properties, which a text knows only by their ids, so whoever writes and reads it
 * says how: `ViewWords`.
 */
const [viewLanguage, newRowLanguage, blockLanguage] = ["view", "new-row", "custom-block"];
/** What such a block is while it is read: its lines, and no View, no button and no Custom block yet. */
const [viewText, newRowText, blockText] = ["viewText", "newRowText", "blockText"];
const ownLanguages: ReadonlyMap<string, string> = new Map([
  [viewLanguage, viewText],
  [newRowLanguage, newRowText],
  [blockLanguage, blockText],
]);

/** How the Views and the buttons for new rows of a text are said in Markdown. */
export interface ViewWords {
  /** Its lines. */
  write: (view: ViewAttrs) => string;
  /** The View these lines say. Throws when they say none. */
  read: (lines: string) => ViewAttrs;
  /** The same for a button. */
  writeNewRow: (button: NewRowAttrs) => string;
  readNewRow: (lines: string) => NewRowAttrs;
  /** A Custom block has nothing but its address. */
  readBlock: (lines: string) => CustomBlockAttrs;
}
type Writes = Pick<ViewWords, "write" | "writeNewRow">;
type Reads = Pick<ViewWords, "read" | "readNewRow" | "readBlock">;

/** For whoever knows no names, and wants no View out of words. */
const onlyDatabase = ({ database }: { database: string }) => `database: ${pageAddressOf(database)}`;
const viewsUnnamed: Writes = { write: onlyDatabase, writeNewRow: onlyDatabase };

function apartFromQuote(block: Extensions[number]): Extensions[number] {
  return apartInItem(block, (_, before) => /^(?:blockquote|callout)$/.test(before?.type ?? ""));
}

const markdown = new MarkdownManager({
  extensions: [
    ...pageBlocks.map((block) => forPages[block.name]?.(block) ?? block),
    LineBreakAlone,
    ...asWords,
  ],
});

// An address without a sign stays words, as the Page it was read from has it.
markdown.instance.use({ tokenizer: { url: () => undefined } });

type MarkJson = NonNullable<JSONContent["marks"]>[number];

/**
 * The mark that stands for a link of Loom's own, or a Date, while it is words, which lead to its
 * address: so a name is escaped as any words are, and bold words around it stay bold
 * as one. Each is one of its own, or two beside each other would be read as one.
 */
const ownMark = (address: string): MarkJson => ({
  type: "link",
  attrs: { href: address, apart: Symbol("link") },
});

/** A link of Loom's own or a Date, by its address in Loom, not by one of a website. */
function ownAt(href: unknown, looks: readonly Mark[] = []): Node | null {
  if (typeof href !== "string") return null;
  const to = linkTargetAt(href);
  if (to) return linkNode(pageSchema, to, looks);
  const date = dateAt(href);
  return date === null ? null : dateNode(pageSchema, date).mark(looks);
}

/** The address of what `ownAt` finds; null for any other node. */
export function addressIn(node: Node): string | null {
  const to = linkTargetOf(node);
  const date = dateValueIn(node);
  return to ? linkAddressOf(to) : date === null ? null : dateAddressOf(date);
}

const inOwnLanguage = (language: string, text: string): JSONContent => ({
  type: "codeBlock",
  attrs: { language, setUp: true },
  content: [{ type: "text", text }],
});

/** The text with each link of Loom's own, each View and each button, as words. */
function withNames(node: JSONContent, nameOf: NameOf, views: Writes): JSONContent {
  if (node.type === "view")
    return inOwnLanguage(viewLanguage, views.write(node.attrs as ViewAttrs));
  if (node.type === "newRow") {
    return inOwnLanguage(newRowLanguage, views.writeNewRow(node.attrs as NewRowAttrs));
  }
  if (node.type === "customBlock") {
    const { block } = node.attrs as CustomBlockAttrs;
    return inOwnLanguage(blockLanguage, `block: ${pageAddressOf(block)}`);
  }
  const to = linkedBy(node.type, node.attrs);
  const date = dateValueOf(node.type, node.attrs);
  if (!to && date === null) {
    return node.content
      ? { ...node, content: node.content.map((inside) => withNames(inside, nameOf, views)) }
      : node;
  }
  return {
    type: "text",
    text: to
      ? nameOf(to, node.attrs?.["words"] as LinesSaid | null | undefined)
      : dateInWords(date!),
    marks: [...(node.marks ?? []), ownMark(to ? linkAddressOf(to) : dateAddressOf(date!))],
  };
}

/**
 * Stands for a backslash until the block is written, as Tiptap would escape that one too. No
 * text has it: it is no character.
 */
const escaping = "\ufdd0";
/** Around the number of an equation until then, for the same reason. */
const equationSign = "\ufdd1";

const hasMark = ({ marks = [] }: JSONContent, type: string) =>
  marks.some((mark) => mark.type === type);

/**
 * The block with its words so put that Markdown takes none of them for a highlight or an
 * equation. Its own equations are words as well, each of which stands for one of `equations`.
 */
function withoutSigns(node: JSONContent, equations: string[], inCell = false): JSONContent {
  const { type, content } = node;
  if (type === "codeBlock" || !content) return node;
  const isIn = inCell || type === "table";
  const isLine = content.some((each) => each.text !== undefined || equationOf(each.type) !== null);
  if (!isLine) {
    return { ...node, content: content.map((each) => withoutSigns(each, equations, isIn)) };
  }
  const written = content.map(({ type: kind, attrs }, at) => {
    const tex = equationOf(kind, attrs);
    return tex === null
      ? null
      : equationWritten(tex, wordsBeside(content[at - 1]), wordsBeside(content[at + 1]), isIn);
  });
  const said = content.map((each, at) => written[at] ?? wordsWritten(each));
  const isWords = said.flatMap((words, at) =>
    Array<boolean>(words.length).fill(
      content[at]!.text !== undefined && !hasMark(content[at]!, "code"),
    ),
  );
  const escaped = signsToEscape(said.join(""), (at) => isWords[at]!);
  let end = 0;
  return {
    ...node,
    content: content.map((each, at) => {
      const from = end;
      end += said[at]!.length;
      if (written[at] != null) {
        equations.push(written[at]);
        const text = `${equationSign}${equations.length - 1}${equationSign}`;
        return { type: "text", text, ...(each.marks ? { marks: each.marks } : {}) };
      }
      if (each.text === undefined || hasMark(each, "code")) return each;
      const signs = [...said[at]!.matchAll(/\$/g)].map(({ index }) => escaped.has(from + index));
      let nth = 0;
      const text = withSignsAsWords(each.text, hasMark(each, Highlight.name), escaping).replaceAll(
        "$",
        () => (signs[nth++] ? `${escaping}$` : "$"),
      );
      return { ...each, text };
    }),
  };
}

/** What stands beside an equation, as far as it counts for that. */
const wordsBeside = (node: JSONContent | undefined): string =>
  node?.text ?? (equationOf(node?.type) === null ? "" : "$");

/** In a cell, which ends at any "|" that isn't escaped, "\|" has to be said in another way. */
function equationWritten(tex: string, before: string, after: string, inCell: boolean): string {
  if (!inCell) return equationMarkdown(tex, before, after);
  const said = tex.replaceAll(/\\\|\s*/g, "\\Vert ");
  return equationMarkdown(said, before, after).replaceAll("|", "\\|");
}

/** About how Markdown has these words, for what comes before and after a "$". */
function wordsWritten(node: JSONContent): string {
  const { text, marks = [] } = node;
  if (text === undefined) return "\n";
  if (hasMark(node, "code")) return `\`${text}\``;
  const words = text.replaceAll(/[\\`*_[\]~]/g, "\\$&");
  const link = marks.find(({ type }) => type === "link");
  if (link) return `[${words}](${link.attrs?.["href"]})`;
  return marks.length > 0 ? `*${words}*` : words;
}

function blockMarkdown(block: JSONContent): string {
  const equations: string[] = [];
  return markdown
    .serialize({ type: "doc", content: [withoutSigns(block, equations)] })
    .replaceAll(/^\n+|\n+$/g, "")
    .replaceAll(escaping, "\\")
    .replaceAll(/\ufdd1(\d+)\ufdd1/g, (_all, at: string) => equations[Number(at)] ?? "");
}

/** Words as they stand in Markdown: none of their signs means anything there. */
export const wordsMarkdown = (text: string): string => blockMarkdown(line(text));

/** Each of these blocks as Markdown. */
export const blocksMarkdown = (
  blocks: readonly Node[],
  nameOf: NameOf,
  views: Writes = viewsUnnamed,
): string[] =>
  blocks.map((block) => blockMarkdown(withNames(block.toJSON() as JSONContent, nameOf, views)));

/** Blocks that hold no link of Loom's own, as one Markdown text. */
export const textMarkdown = (blocks: readonly JSONContent[]): string =>
  blocks.map(blockMarkdown).filter(Boolean).join(between);

/** What a Page says, without its title; `nameOf` says what a link shows. */
export function pageMarkdown(doc: Node, nameOf: NameOf, views?: Writes): string {
  return blocksMarkdown(doc.children, nameOf, views)
    .join(between)
    .replaceAll(/^\n+|\n+$/g, "");
}

/** The blocks Markdown makes, all of which a Page can hold. Without `views` one of those stays code. */
export function readMarkdown(text: string, views?: Reads): Node[] {
  const { content = [] } = markdown.parse(text.toWellFormed().replaceAll(/\r\n?/g, "\n"));
  return content
    .map((block) => withViews(block, views))
    .flatMap((block) => read(block, false))
    .flatMap(asBlocks);
}

/** The same with what is written as a View or a button as that. */
function withViews(node: JSONContent, views: Reads | undefined): JSONContent {
  if (![viewText, newRowText, blockText].includes(node.type ?? "")) {
    return node.content
      ? { ...node, content: node.content.map((inside) => withViews(inside, views)) }
      : node;
  }
  if (!views) return { ...node, type: "codeBlock" };
  const lines = (node.content ?? []).map(({ text = "" }) => text).join("");
  if (node.type === blockText) return { type: "customBlock", attrs: { ...views.readBlock(lines) } };
  return node.type === viewText
    ? { type: "view", attrs: views.read(lines) }
    : { type: "newRow", attrs: views.readNewRow(lines) };
}

/** An Attachment that is about to stand in a Page: with `width` and `height` it is a picture. */
export type NewAttachment = FileAttrs & Partial<Pick<PictureAttrs, "width" | "height">>;

/** What a picture's line says once it stands in a Page (attachment-blocks.ts): it needs nothing more. */
const isWhole = (source: string, title: string) =>
  source.startsWith("/attachments/") && /^\d+×\d+, \w+, \d+ bytes$/.test(title);

/**
 * An agent's Markdown with each line `![caption](source)` as a Page writes such a
 * line, once `bring` has the picture, or a file of any other kind, from its source.
 * The line may say how wide a picture stands: `![caption](source "medium")`.
 */
export async function withAttachments(
  text: string,
  bring: (source: string) => Promise<NewAttachment>,
): Promise<string> {
  const lines = linesIn(text);
  for (const { at, indent, caption, source, title } of pictureLinesIn(lines)) {
    if (isWhole(source, title)) continue;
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
  const isPicture = width !== undefined && height !== undefined;
  const block = isPicture
    ? pageSchema.node("picture", { ...file, width, height, shown, caption })
    : pageSchema.node("file", file);
  // Neither has a link to a Page in it.
  return blocksMarkdown([block], () => "")[0]!;
}

/** What was parsed as a Page holds it; what doesn't fit where it stands goes on without its frame. */
function read({ type = "", text, attrs, marks = [], content = [] }: JSONContent, inCode: boolean) {
  if (type === "text") {
    const link = marks.find((mark) => mark.type === "link");
    const looks = marks.filter((mark) => mark !== link).flatMap(readMark);
    const own = ownAt(link?.attrs?.["href"], looks);
    if (own) return [own];
    const equation = marks.find((mark) => equationOf(mark.type) !== null);
    if (equation) {
      const tex = equationOf(equation.type, equation.attrs)!;
      return [equationNode(pageSchema, tex).mark(looks.concat(link ? readMark(link) : []))];
    }
    // A line of Markdown that goes on in the next one is one line of text.
    const words = inCode ? text : text?.replaceAll(/ *\n */g, " ");
    // Code takes no other look: added one by one, those that don't go together aren't.
    const fitting = marks.flatMap(readMark).reduce((all, mark) => mark.addToSet(all), Mark.none);
    return words ? [pageSchema.text(words, fitting)] : [];
  }
  const kind = pageSchema.nodes[type];
  const inside: Node[] = content.flatMap((each) => read(each, Boolean(kind?.spec.code)));
  if (!kind) return inside;
  const fitting = kind.inlineContent
    ? inside.flatMap((node) => (node.isInline ? [node] : wordsIn(node)))
    : inside.flatMap((node) => (node.isInline ? [paragraph(node)] : [node]));
  // A cell holds lines alone, a quote and a callout lists as well.
  const lines = () =>
    fitting.flatMap((each) => (kind.contentMatch.matchType(each.type) ? [each] : asLines(each)));
  const node = made(kind, attrs, fitting) ?? made(kind, attrs, lines());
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
  const equation = equationIn(node);
  if (equation !== null) return [paragraph(equationNode(pageSchema, equation))];
  const website = embedIn(node)?.address;
  if (website) {
    return [paragraph(pageSchema.text(website, [pageSchema.mark("link", { href: website })]))];
  }
  const database = aboutIn(node);
  // Where only lines can be, a link to its Page is what is left of a View, a button or a Custom block.
  if (database !== null) return [paragraph(linkNode(pageSchema, { kind: "page", id: database }))];
  const name = tabIn(node)?.title;
  if (name) return [paragraph(pageSchema.text(name)), ...node.children.flatMap(asLines)];
  if (!node.isTextblock) return node.children.flatMap(asLines);
  if (!node.type.spec.code) return [paragraph(...node.children)];
  return node.textContent
    .split("\n")
    .map((text) => paragraph(...(text ? [pageSchema.text(text)] : [])));
}

function readMark({ type, attrs }: MarkJson) {
  try {
    const mark = pageSchema.mark(type, attrs);
    paragraph(pageSchema.text("x", [mark])).check();
    return [mark];
  } catch {
    return [];
  }
}

const paragraph = (...inline: Node[]): Node => pageSchema.node("paragraph", null, inline);
const wordsIn = (node: Node): Node[] => (node.isInline ? [node] : node.children.flatMap(wordsIn));

/** As a Page's text holds it by itself: a table's row without its table becomes its words. */
function asBlocks(node: Node): Node[] {
  if (node.isInline) return [paragraph(node)];
  if (pageSchema.topNodeType.contentMatch.matchType(node.type)) return [node];
  return node.children.length > 0 ? node.children.flatMap(asBlocks) : [paragraph()];
}

/** A text of these blocks; an empty one has one empty line, as a new Page does. */
export const docOf = (blocks: readonly Node[]): Node =>
  pageSchema.node("doc", null, Fragment.from(blocks.length > 0 ? [...blocks] : [paragraph()]));
