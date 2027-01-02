// What puts a Page's text in parts: a section that folds, with a title over its blocks, and
// columns side by side. Both hold blocks as the text itself does. Whether a section is
// folded shut is no part of the text: each device keeps that (apps/web/src/pages/folds.ts).
//
// A third, `styled`, puts blocks in a box that a look of the Page's own draws. A fourth,
// `synced`, holds blocks that say the same wherever one with its id stands (synced-blocks.ts).
//
// Markdown has a sign for none of them, so they are written as tags on lines of their own, with
// Markdown between them: `<details>` as GitHub has it, `<columns>`, `<styled>` and `<synced>`
// for Loom alone.

import {
  type JSONContent,
  type MarkdownLexerConfiguration,
  type MarkdownParseHelpers,
  type MarkdownToken,
  type MarkdownTokenizer,
  InputRule,
  Node,
} from "@tiptap/core";
import type { Node as ProseNode } from "@tiptap/pm/model";
import { areWidths, ownWidths, widthsLike } from "./column-widths.ts";

/** The tags that hold blocks, as `tagged` was asked for them. */
const tagNames = new Set<string>();

const styled = "styled";
const synced = "synced";

/** As many columns as have room for words beside each other. */
export const mostColumns = 3;

const Fold = Node.create({
  name: "fold",
  group: "block",
  content: "foldTitle block+",
  defining: true,
  parseHTML: () => [{ tag: "details" }],
  // Open, so that another program shows all of it.
  renderHTML: () => ["details", { open: "" }, 0],
  renderMarkdown: ({ content: [title, ...blocks] = [] }, { renderChildren }) =>
    [
      "<details>",
      renderChildren(title ? [title] : []),
      ...within(blocks, renderChildren),
      "</details>",
    ].join("\n"),
  markdownTokenizer: tagged("fold", "details"),
  parseMarkdown: (token, helpers) => {
    const { title, level = null, inside } = token as TaggedToken;
    return helpers.createNode("fold", {}, [
      helpers.createNode("foldTitle", { level }, helpers.parseInline(title ?? [])),
      ...blocksIn(inside, helpers),
    ]);
  },
});

/** How large a section's title is: as a heading of that size, or null for the text's own. */
export type FoldLevel = 1 | 2 | 3 | null;
const foldLevels: readonly unknown[] = [1, 2, 3, null] satisfies FoldLevel[];

const FoldTitle = Node.create({
  name: "foldTitle",
  content: "inline*",
  defining: true,
  selectable: false,
  addAttributes: () => ({
    level: {
      default: null,
      validate: (level: unknown) => {
        if (!foldLevels.includes(level)) throw new RangeError("No heading has such a size");
      },
    },
  }),
  parseHTML: () => [
    {
      tag: "summary",
      // The heading in it is its size, no block of its own.
      getAttrs: (title) => ({ level: levelOf(title.querySelector("h1, h2, h3")?.tagName) }),
      contentElement: (title: { querySelector: (selector: string) => unknown }) =>
        title.querySelector("h1, h2, h3") ?? title,
    },
  ],
  renderHTML: ({ node }) => {
    const level = headingLevelOf(node);
    return level === null ? ["summary", 0] : ["summary", [`h${level}`, 0]];
  },
  renderMarkdown: ({ attrs, content = [] }, { renderChildren }) => {
    // Readers of Markdown take it as HTML, in which its signs would show (written-out.ts).
    const words = attrs?.["plain"]
      ? content.map(({ type, text = "" }) =>
          type === "hardBreak" ? "<br>" : text.replaceAll("&", "&amp;").replaceAll("<", "&lt;"),
        )
      : [renderChildren(content)];
    const line = words.join("").replaceAll(/\s*\n\s*/g, " ");
    const level = attrs?.["level"] as number | null | undefined;
    return `<summary>${level ? `<h${level}>${line}</h${level}>` : line}</summary>`;
  },
  // "# " makes the title as large as it makes a line.
  addInputRules: () => [
    new InputRule({
      find: /^(#{1,3})\s$/,
      handler: ({ state: { tr }, range, match }) => {
        const $from = tr.doc.resolve(range.from);
        if ($from.parent.type.name !== "foldTitle") return null;
        tr.delete(range.from, range.to).setNodeAttribute($from.before(), "level", match[1]!.length);
        return undefined;
      },
    }),
  ],
});

const levelOf = (tag: string | undefined): FoldLevel =>
  (Number(/^h([1-3])$/i.exec(tag ?? "")?.[1]) || null) as FoldLevel;

/** How large a heading is, also one that is a section's title; null for any other node. */
export const headingLevelOf = ({ type, attrs }: ProseNode): FoldLevel =>
  type.name === "heading" || type.name === "foldTitle" ? (attrs["level"] as FoldLevel) : null;

const Columns = Node.create({
  name: "columns",
  group: "block",
  content: `column{2,${mostColumns}}`,
  // Nothing goes into one or out of it by Backspace at its edge.
  isolating: true,
  addAttributes: () => ({
    /** How wide each is (column-widths.ts); null for equally wide. */
    widths: {
      default: null,
      validate: (value: unknown) => {
        if (!areWidths(value)) throw new RangeError("These are no widths of columns");
      },
    },
  }),
  parseHTML: () => [
    {
      tag: "div[data-columns]",
      getAttrs: (columns) => ({ widths: widthsRead(columns.dataset["widths"]) }),
    },
  ],
  // Two boxes: the inner one lays the columns out by how wide the outer one is.
  renderHTML: ({ node }) => {
    const widths = ownWidths(node);
    const own = widths ? { "data-widths": widths.join(" ") } : {};
    return ["div", { "data-columns": "", ...own }, ["div", 0]];
  },
  renderMarkdown: ({ attrs, content = [] }, { renderChildren }) => {
    const widths = attrs?.["widths"] as number[] | null | undefined;
    const own = widths?.length === content.length ? ` widths="${widths.join(" ")}"` : "";
    const columns = content.map((column) => renderChildren([column]));
    return [`<columns${own}>`, ...columns, "</columns>"].join("\n");
  },
  markdownTokenizer: tagged("columns", "columns"),
  parseMarkdown: (token, helpers) => {
    const { inside, raw = "" } = token as TaggedToken;
    const all = inside.flatMap((each) => {
      if (each.type === "column") return [blocksIn((each as TaggedToken).inside, helpers)];
      // Whatever an agent wrote between two of them.
      const blocks = helpers.parseChildren([each]);
      return blocks.length > 0 ? [blocks] : [];
    });
    // One is no columns, and what is too many goes on in the last one.
    if (all.length < 2) return all.flat();
    const columns = [...all.slice(0, mostColumns - 1), all.slice(mostColumns - 1).flat()].filter(
      (blocks) => blocks.length > 0,
    );
    const widths = widthsRead(
      /^\s*<columns\s[^<>]*?\bwidths\s*=\s*["']([^"'<>]*)["']/i.exec(raw)?.[1],
    );
    return helpers.createNode(
      "columns",
      // Said for another number of columns they say nothing.
      { widths: widths?.length === columns.length ? widths : null },
      columns.map((blocks) => helpers.createNode("column", {}, blocks)),
    );
  },
});

/** "8 4", or in whatever proportions an agent wrote them: "2 1", "66% 33%". */
function widthsRead(written: string | undefined): number[] | null {
  const said = written?.match(/\d+(?:\.\d+)?/g)?.map(Number) ?? [];
  return said.length < 2 || said.length > mostColumns ? null : widthsLike(said);
}

const Column = Node.create({
  name: "column",
  content: "block+",
  isolating: true,
  selectable: false,
  parseHTML: () => [{ tag: "div[data-column]" }],
  renderHTML: () => ["div", { "data-column": "" }, 0],
  renderMarkdown: ({ content = [] }, { renderChildren }) =>
    ["<column>", ...within(content, renderChildren), "</column>"].join("\n"),
  markdownTokenizer: tagged("column", "column"),
  parseMarkdown: (token, helpers) => blocksIn((token as TaggedToken).inside, helpers),
});

/**
 * Blocks in a box that is drawn by one of the looks their Page has, by its name. One that the
 * Page has no look for is drawn as if it weren't there.
 */
const Styled = Node.create({
  name: styled,
  group: "block",
  content: "block+",
  defining: true,
  addAttributes: () => ({
    look: { validate: "string", rendered: false, parseHTML: (box) => box.dataset["look"] ?? "" },
  }),
  parseHTML: () => [{ tag: "div[data-look]" }],
  renderHTML: ({ node }) => ["div", { "data-look": node.attrs["look"] as string }, 0],
  renderMarkdown: ({ attrs, content = [] }, { renderChildren }) =>
    [
      `<styled look="${inTag(String(attrs?.["look"]))}">`,
      ...within(content, renderChildren),
      "</styled>",
    ].join("\n"),
  markdownTokenizer: tagged(styled, "styled"),
  parseMarkdown: (token, helpers) => {
    const { inside, raw = "" } = token as TaggedToken;
    const [, , look] = /^\s*<styled\s[^<>]*?\blook\s*=\s*(["'])(.*?)\1/i.exec(raw) ?? [];
    const blocks = blocksIn(inside, helpers);
    // Without a name it is nothing around them.
    return look?.trim()
      ? helpers.createNode(styled, { look: outOfTag(look).trim() }, blocks)
      : blocks;
  },
});

/** How an id is written. A block with another is none. */
const anId = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/;

/** Blocks that stand in several Pages: each has them in full, and Loom keeps them the same. */
const Synced = Node.create({
  name: synced,
  group: "block",
  content: "block+",
  defining: true,
  // What is typed beside it doesn't get into the other Pages by Backspace at its edge.
  isolating: true,
  addAttributes: () => ({
    id: {
      validate: (id: unknown) => {
        if (typeof id !== "string" || !anId.test(id)) throw new RangeError("This is no id");
      },
      rendered: false,
      parseHTML: (box) => box.dataset["synced"],
    },
  }),
  parseHTML: () => [
    {
      tag: "div[data-synced]",
      getAttrs: (box) => (anId.test(box.dataset["synced"] ?? "") ? null : false),
    },
  ],
  renderHTML: ({ node }) => ["div", { "data-synced": node.attrs["id"] as string }, 0],
  renderMarkdown: ({ attrs, content = [] }, { renderChildren }) =>
    [`<synced id="${attrs?.["id"]}">`, ...within(content, renderChildren), "</synced>"].join("\n"),
  markdownTokenizer: tagged(synced, "synced"),
  parseMarkdown: (token, helpers) => {
    const { inside, raw = "" } = token as TaggedToken;
    const [, id = ""] = /^\s*<synced\s[^<>]*?\bid\s*=\s*["']([^"'<>]*)["']/i.exec(raw) ?? [];
    const blocks = blocksIn(inside, helpers);
    // Without an id nothing says what it is the same as.
    return anId.test(id) ? helpers.createNode(synced, { id }, blocks) : blocks;
  },
});

const signs: readonly [string, string][] = [
  ["&", "&amp;"],
  ['"', "&quot;"],
  ["<", "&lt;"],
  [">", "&gt;"],
];
export const inTag = (text: string) =>
  signs.reduce((all, [sign, as]) => all.replaceAll(sign, as), text);
export const outOfTag = (text: string) =>
  signs.toReversed().reduce((all, [sign, as]) => all.replaceAll(as, sign), text);

/** The look a node of the text gives what is in it; null for any other node. */
export const lookOf = (node: ProseNode | null | undefined): string | null =>
  node?.type.name === styled ? (node.attrs["look"] as string) : null;

/** The id of a block that stands in several Pages; null for any other node. */
export const syncedIdOf = (node: ProseNode | null | undefined): string | null =>
  node?.type.name === synced ? (node.attrs["id"] as string) : null;

/** The id of the synced block that a place in a text is in; null in none. */
export function syncedAround(doc: ProseNode, pos: number): string | null {
  const $pos = doc.resolve(pos);
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    const id = syncedIdOf($pos.node(depth));
    if (id !== null) return id;
  }
  return null;
}

/** The names of the looks a text asks for. */
export function looksIn(doc: ProseNode): Set<string> {
  const found = new Set<string>();
  doc.descendants((node) => {
    const look = lookOf(node);
    if (look !== null) found.add(look);
    return !node.isTextblock;
  });
  return found;
}

export const sectionBlocks = [Fold, FoldTitle, Columns, Column, Styled, Synced];

// ---------------------------------------------------------------- as Markdown

/** What stands for a line without words, which would be nothing between two tags. */
const emptyLine = "&nbsp;";

/** The blocks between two tags, with an empty line around each. */
export const within = (
  blocks: readonly JSONContent[],
  render: (nodes: JSONContent[]) => string,
): string[] => [
  "",
  ...blocks.flatMap((block) => [render([block]).replaceAll(/^\n+|\n+$/g, "") || emptyLine, ""]),
];

export interface TaggedToken extends MarkdownToken {
  /** What is in `<summary>`. */
  title?: MarkdownToken[];
  /** Of the heading that is all of `<summary>`. */
  level?: FoldLevel;
  inside: MarkdownToken[];
}

export const blocksIn = (tokens: MarkdownToken[], helpers: MarkdownParseHelpers): JSONContent[] => {
  const blocks = helpers.parseChildren(tokens);
  return blocks.length > 0 ? blocks : [helpers.createNode("paragraph")];
};

/** Reads a tag that starts a line, to the end tag that belongs to it. Without one it stays words. */
export function tagged(name: string, tag: string): MarkdownTokenizer {
  tagNames.add(tag);
  const opens = new RegExp(`^ {0,3}<${tag}(?:\\s[^<>]*)?>`, "i");
  return {
    name,
    level: "block",
    start: (text) => text.search(new RegExp(`^ {0,3}<${tag}[\\s>]`, "im")),
    tokenize: (text, _tokens, lexer) => {
      const [opening] = opens.exec(text) ?? [];
      if (opening === undefined) return undefined;
      const length = lengthOfTagged(text, tag);
      if (length === null) return undefined;
      const raw = text.slice(0, length);
      const all = raw.slice(opening.length, raw.toLowerCase().lastIndexOf(`</${tag}`));
      return tag === "details"
        ? { type: name, raw, ...foldParts(all, lexer) }
        : { type: name, raw, inside: lexer.blockTokens(all.replace(/^\s*\n/, "")) };
    },
  };
}

function foldParts(
  text: string,
  lexer: MarkdownLexerConfiguration,
): Pick<TaggedToken, "title" | "level" | "inside"> {
  const found = /^\s*<summary(?:\s[^<>]*)?>([\s\S]*?)<\/summary>/i.exec(text);
  const line = found?.[1]!.replaceAll(/\s+/g, " ").trim() ?? "";
  // Those smaller than a Page has are as its smallest.
  const [, size, words] = /^<h([1-6])(?:\s[^<>]*)?>\s*(.*?)\s*<\/h\1>$/i.exec(line) ?? [];
  const title = words ?? line;
  const level = size === undefined ? null : (Math.min(Number(size), 3) as FoldLevel);
  const rest = text.slice(found?.[0].length ?? 0).replace(/^\s*\n/, "");
  return { title: lexer.inlineTokens(title), level, inside: lexer.blockTokens(rest) };
}

/** How far it goes, by the lines that start and end one, but for those in code. */
function lengthOfTagged(text: string, tag: string): number | null {
  const [opens, closes] = [
    new RegExp(`<${tag}(?=[\\s>])`, "gi"),
    new RegExp(`</${tag}\\s*>`, "gi"),
  ];
  let depth = 0;
  for (const { at, line, words } of linesOutsideCode(text)) {
    depth += words.match(opens)?.length ?? 0;
    const ends = [...words.matchAll(closes)];
    depth -= ends.length;
    if (depth <= 0) {
      const last = ends.at(-1);
      if (!last) return null;
      const end = at + last.index + last[0].length;
      // What stands behind it in its line isn't lost.
      return line.slice(last.index + last[0].length).trim() === "" ? at + line.length : end;
    }
  }
  return null;
}

/** What a line of Markdown can start with: the signs of lists and quotes. */
const signsBefore = String.raw`\s*(?:[-*+>]\s+|\d+[.)]\s+)*`;
const fenceIn = new RegExp(`^${signsBefore}(\`{3,}|~{3,})(.*)$`);

/** The lines that are no code, and where each starts; in `words` what is code in it is blank. */
function* linesOutsideCode(text: string): Generator<{ at: number; line: string; words: string }> {
  let at = 0;
  let fence: string | null = null;
  for (const line of text.split("\n")) {
    const sign = fenceIn.exec(line);
    if (fence !== null) {
      if (sign?.[1]!.startsWith(fence) && sign[2]!.trim() === "") fence = null;
    } else if (sign && !(sign[1]!.startsWith("`") && sign[2]!.includes("`"))) fence = sign[1]!;
    else {
      const words = line.replaceAll(/(`+)(?!`).*?(?<!`)\1(?!`)/g, (code) =>
        " ".repeat(code.length),
      );
      yield { at, line, words };
    }
    at += line.length + 1;
  }
}

/**
 * The first tag around blocks that has no end, or no beginning: what it stands around would
 * fall apart, and the tag become words. Null when each has its other half.
 */
export function unevenTag(text: string): string | null {
  const tags = new RegExp(`<(/?)(${[...tagNames].join("|")})(?=[\\s>]|$)[^<>]*>?`, "gi");
  const open: string[] = [];
  for (const { words } of linesOutsideCode(text)) {
    for (const { 0: whole, 1: ends, 2: name, index } of words.matchAll(tags)) {
      const tag = name!.toLowerCase();
      // Further in, it is a word of its line.
      const isFirst = startsLine.test(words.slice(0, index));
      if (!ends) {
        if (isFirst || open.includes(tag)) open.push(tag);
      } else if (open.at(-1) === tag) open.pop();
      else if (open.includes(tag)) return `<${open.at(-1)}>`;
      else if (isFirst) return whole;
    }
  }
  return open.length > 0 ? `<${open.at(-1)}>` : null;
}

/** Nothing but signs and other tags. */
const startsLine = new RegExp(`^${signsBefore}(?:<[^<>]*>\\s*)*$`);
