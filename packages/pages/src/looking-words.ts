// Words in a line that are drawn by one of the looks their Page has, by its name: as `styled`
// does it for blocks (section-blocks.ts). One that the Page has no look for changes nothing. In
// Markdown they are written as a tag, since there is no sign for it.

import { Mark } from "@tiptap/core";
import type { Mark as ProseMark, Node as ProseNode } from "@tiptap/pm/model";
import { inTag, lookOf, outOfTag } from "./section-blocks.ts";

const name = "looking";

const opens = /^<words\s[^<>]*?\blook\s*=\s*(["'])(.*?)\1[^<>]*>/i;
/** An end tag, another start, and code, in which neither is one. */
const parts = /(`+)(?!`)[^]*?[^`]\1(?!`)|<(\/?)words(?=[\s>])[^<>]*>/gi;

/** Where the words end that start at `from`, and what comes behind their end tag. */
function endOf(text: string, from: number): { inside: number; after: number } | null {
  let depth = 1;
  parts.lastIndex = from;
  for (let found = parts.exec(text); found; found = parts.exec(text)) {
    if (found[1] !== undefined) continue;
    depth += found[2] === "/" ? -1 : 1;
    if (depth === 0) return { inside: found.index, after: parts.lastIndex };
  }
  return null;
}

export const LookingWords = Mark.create({
  name,
  // What is typed right behind them is as the rest of the line.
  inclusive: false,
  addAttributes: () => ({
    look: {
      validate: "string",
      rendered: false,
      parseHTML: (words) => words.getAttribute("data-words-look") ?? "",
    },
  }),
  parseHTML: () => [
    {
      tag: "span[data-words-look]",
      getAttrs: (words) => (words.getAttribute("data-words-look")?.trim() ? null : false),
    },
  ],
  renderHTML: ({ mark }) => ["span", { "data-words-look": mark.attrs["look"] as string }, 0],
  renderMarkdown: (node, { renderChildren }) =>
    `<words look="${inTag(String(node.attrs?.["look"]))}">${renderChildren(node.content ?? [])}</words>`,
  markdownTokenName: name,
  markdownTokenizer: {
    name,
    level: "inline",
    start: (text) => text.search(/<words\s/i),
    tokenize: (text, _tokens, { inlineTokens }) => {
      const [opening, , look] = opens.exec(text) ?? [];
      if (opening === undefined || !look?.trim()) return undefined;
      const end = endOf(text, opening.length);
      // Nothing to look like anything.
      if (end === null || end.inside === opening.length) return undefined;
      return {
        type: name,
        raw: text.slice(0, end.after),
        look: outOfTag(look).trim(),
        tokens: inlineTokens(text.slice(opening.length, end.inside)),
      };
    },
  },
  parseMarkdown: (token, helpers) =>
    helpers.applyMark(name, helpers.parseInline(token.tokens ?? []), { look: token["look"] }),
});

/** The look that a mark gives its words; null for any other mark. */
export const lookOfWords = (mark: ProseMark): string | null =>
  mark.type.name === name ? (mark.attrs["look"] as string) : null;

/** Whether this is such a mark, written as JSON. */
export const isLookOfWords = ({ type }: { type: string }): boolean => type === name;

/** The names of the looks a text asks for, for its blocks and for its words. */
export function looksIn(doc: ProseNode): Set<string> {
  const found = new Set<string>();
  doc.descendants((node) => {
    for (const look of [lookOf(node), ...node.marks.map(lookOfWords)]) {
      if (look !== null) found.add(look);
    }
  });
  return found;
}
