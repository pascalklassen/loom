// Words with a marker's colour under them. There is one, the Theme's (`--highlight`), so
// that a Page stays calm. In Markdown it is "==words==", as other note apps write it.

import { Mark, markInputRule } from "@tiptap/core";

const name = "highlight";

/** Where one starts, whatever comes before it. */
const starts = /==(?![\s=])/;
/** Between the signs: an escaped sign and code count as one. */
const whole = /^==(?![\s=])((?:\\[^]|(`+)(?!`)[^]*?[^`]\2(?!`)|[^\\])+?)(?<!\s)==/;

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
      const [raw, words] = whole.exec(text) ?? [];
      return raw === undefined || words === undefined
        ? undefined
        : { type: name, raw, tokens: inlineTokens(words) };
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
