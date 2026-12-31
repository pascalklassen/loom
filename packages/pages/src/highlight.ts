// Words with a marker's colour under them. There is one, the Theme's (`--highlight`), so
// that a Page stays calm. In Markdown it is "==words==", as other note apps write it.

import { Mark, markInputRule } from "@tiptap/core";

const name = "highlight";

/** Where one starts, whatever comes before it. */
const starts = /==(?![\s=])/;
/**
 * Where the words end that `text` highlights from its start on: at a "==" right after one of
 * them, which is neither escaped nor in code. Null when there is none.
 */
function endOfWords(text: string): number | null {
  if (text.search(starts) !== 0) return null;
  for (let at = 2; at < text.length; at += 1) {
    const sign = text[at];
    if (sign === "\\") at += 1;
    else if (sign === "`") at = endOfCode(text, at) - 1;
    else if (at > 2 && text.startsWith("==", at) && !/\s/.test(text[at - 1]!)) return at;
  }
  return null;
}

/** Behind the code that starts at `at`; behind its signs alone where it never ends. */
function endOfCode(text: string, at: number): number {
  const [signs] = /^`+/.exec(text.slice(at, at + 100))!;
  const inside = at + signs.length;
  for (const { 0: other, index } of text.slice(inside).matchAll(/`+/g)) {
    if (other === signs) return inside + index + other.length;
  }
  return inside;
}

export const Highlight = Mark.create({
  name,
  parseHTML: () => [{ tag: "mark" }],
  renderHTML: () => ["mark", 0],
  renderMarkdown: (node, { renderChildren }) => `==${renderChildren(node)}==`,
  markdownTokenName: name,
  markdownTokenizer: {
    name,
    level: "inline",
    start: (text) => text.search(starts),
    tokenize: (text, _tokens, { inlineTokens }) => {
      const end = endOfWords(text);
      return end === null
        ? undefined
        : { type: name, raw: text.slice(0, end + 2), tokens: inlineTokens(text.slice(2, end)) };
    },
  },
  parseMarkdown: ({ tokens = [] }, helpers) => helpers.applyMark(name, helpers.parseInline(tokens)),
  addKeyboardShortcuts() {
    return { "Mod-Shift-h": () => this.editor.commands.toggleMark(name) };
  },
  addInputRules() {
    return [markInputRule({ find: /(?:^|[^=])(==(?![\s=])([^=]+)(?<!\s)==)$/, type: this.type })];
  },
});

/** A highlight's sign in words, and in a highlight any "=", which could end it. */
const signs = { apart: /(?<==)=(?==*(?:[^\s=]|$))/g, highlighted: /=/g };

/** The words with `before` ahead of each "=" that would else start a highlight, or end the one they are in. */
export const withSignsAsWords = (words: string, isHighlighted: boolean, before: string): string =>
  words.replaceAll(isHighlighted ? signs.highlighted : signs.apart, `${before}=`);
