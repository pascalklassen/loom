// Equations, kept as the TeX they are written in: one among the words of a line, or one as a
// block of its own. The web app draws them (apps/web/src/pages/equation-view.tsx). In Markdown
// they are "$x^2$" and, with "$$" on the lines around it, a block, as other note apps and
// Claude write them.
//
// A "$" is in most texts a price. So one only starts an equation where no space follows it,
// and ends it where none is before it and no letter or number comes next.

import { InputRule, Node as Block } from "@tiptap/core";
import type { Node, Schema } from "@tiptap/pm/model";

const [inLine, asBlock] = ["equation", "equationBlock"];

/** What says in HTML that an element is one, with its TeX. */
export const equationAttribute = "data-equation";

// ---------------------------------------------------------------- "$"

interface FoundEquation {
  tex: string;
  /** Behind its last sign. */
  end: number;
}

const wordAfter = /^[\p{L}\p{N}_]/u;
/** Whether "$x$" can stand behind these words. */
const startsAfter = (before: string): boolean => !/[\p{L}\p{N}_$]$/u.test(before);

/** "$5-" and "$5 and HK": a number, and then words without any sign of an equation. */
const isPrice = (tex: string): boolean =>
  /^\d[\d.,]*[^\p{L}\d.,]/u.test(tex) &&
  !/[\\^_=+*{}<>]/.test(tex) &&
  !/^[\d.,\s/()·:-]*[\d)]$/.test(tex);

/** How far the end of "$`…`$" is looked for. */
const longestInTicks = 10_000;

/** The equation this Markdown starts with; null when it starts with none. */
function equationAtStart(text: string): FoundEquation | null {
  const signs = text.startsWith("$$") ? "$$" : "$";
  if (!text.startsWith(signs) || text.startsWith("$$$")) return null;
  // GitHub's way, for what the plain one can't say.
  if (text.startsWith("$`")) {
    const end = text.slice(0, longestInTicks).indexOf("`$", 2);
    return end < 0 ? null : { tex: text.slice(2, end).trim(), end: end + 2 };
  }
  let at = signs.length;
  while (at < text.length && text[at] !== "$") at += text[at] === "\\" ? 2 : 1;
  if (at >= text.length) return null;
  const inside = text.slice(signs.length, at);
  const end = at + signs.length;
  const tex = inOneLine(inside);
  if (tex === "" || text.slice(at, end) !== signs || text[end] === "$") return null;
  if (signs === "$" && (inside.trim() !== inside || isPrice(tex))) return null;
  return wordAfter.test(text.slice(end, end + 2)) ? null : { tex, end };
}

/** The same behind other Markdown. */
const equationAfter = (before: string, text: string): FoundEquation | null =>
  text.startsWith("$`") || startsAfter(before) ? equationAtStart(text) : null;

/** Whether a "$" could start an equation there, were there an end to it. */
const couldStart = (before: string, text: string): boolean =>
  text.startsWith("$`") || (startsAfter(before) && /^\$(?:\$|\S)/.test(text));

/**
 * Where in a line of Markdown a "$" has to be escaped to stay a word: nowhere, unless one of
 * them would be read as an equation. `isWord` says of a place whether it is among words.
 */
export function signsToEscape(line: string, isWord: (at: number) => boolean): Set<number> {
  const signs = [...line.matchAll(/\$/g)].flatMap(({ index: at }) =>
    isWord(at) ? { at, before: line.slice(Math.max(0, at - 2), at), text: line.slice(at) } : [],
  );
  if (!signs.some(({ before, text }) => equationAfter(before, text))) return new Set();
  // All of them, as one that is escaped no longer ends what another before it starts.
  return new Set(signs.flatMap(({ at, before, text }) => (couldStart(before, text) ? at : [])));
}

const inOneLine = (tex: string): string => tex.replaceAll(/\s*\n\s*/g, " ").trim();

/** A block of its own that this Markdown starts with. */
function blockAtStart(text: string): FoundEquation | null {
  const found = /^ {0,3}\$\$((?:\\[^]|[^\\$])*)\$\$[ \t]*(?:\n|$)/.exec(text);
  return found && { tex: found[1]!.trim(), end: found[0].length };
}

/**
 * TeX as an equation in a line, between these words. What the signs alone would not say, such
 * as an "n" with a letter right after it, is said in ticks.
 */
export function equationMarkdown(tex: string, before: string, after: string): string {
  const line = inOneLine(tex);
  const plain = `$${line}$`;
  const found = startsAfter(before) ? equationAtStart(plain + after) : null;
  if (found?.tex === line && found.end === plain.length) return plain;
  return `$\`${line.replaceAll("`$", "` $")}\`$`;
}

/** An equation in a text: `at` is where its first sign is, and `end` behind its last one. */
export interface EquationInText extends FoundEquation {
  at: number;
  /** It has its lines for itself. */
  inBlock: boolean;
}

/** The equations in this Markdown, from left to right. It has to be without code. */
export function* equationsIn(text: string): Generator<EquationInText> {
  const signs = /\\[^]|\$/g;
  for (let sign = signs.exec(text); sign; sign = signs.exec(text)) {
    const at = sign.index;
    const found =
      sign[0] === "$" ? equationAfter(text.slice(Math.max(0, at - 2), at), text.slice(at)) : null;
    if (!found) continue;
    const end = at + found.end;
    const inBlock =
      text.startsWith("$$", at) &&
      /(?:^|\n) *$/.test(text.slice(0, at)) &&
      /^[ \t]*(?:\n|$)/.test(text.slice(end));
    yield { at, end, inBlock, tex: inBlock ? text.slice(at + 2, end - 2).trim() : found.tex };
    signs.lastIndex = end;
  }
}

// ---------------------------------------------------------------- the nodes

const texIn = (node: Node): string => node.attrs["tex"] as string;

const tex = {
  default: "",
  validate: "string",
  parseHTML: (element: { getAttribute: (name: string) => string | null }) =>
    element.getAttribute(equationAttribute) ?? "",
  rendered: false,
};

const Equation = Block.create({
  name: inLine,
  group: "inline",
  inline: true,
  atom: true,
  // The caret goes past it as past a letter, like a Date.
  selectable: false,
  addAttributes: () => ({ tex }),
  extendNodeSchema: ({ name }) => (name === inLine ? { leafText: texIn } : {}),
  parseHTML: () => [{ tag: `span[${equationAttribute}]` }],
  renderHTML: ({ node }) => ["span", { [equationAttribute]: texIn(node) }, `$${texIn(node)}$`],
  renderText: () => "\ufffc",
  markdownTokenName: inLine,
  markdownTokenizer: {
    name: inLine,
    level: "inline",
    start: (text) => text.indexOf("$"),
    tokenize: (text, tokens) => {
      const found = equationAfter(tokens.at(-1)?.raw ?? "", text);
      return found
        ? { type: inLine, raw: text.slice(0, found.end), text: found.tex, tokens: [] }
        : undefined;
    },
  },
  // Words until they are read (markdown.ts), so that they get the looks they stand in.
  parseMarkdown: ({ text = "" }) => ({
    type: "text",
    text: "Equation",
    marks: [{ type: inLine, attrs: { tex: text, apart: Symbol(inLine) } }],
  }),
  addInputRules() {
    const { type } = this;
    return [
      new InputRule({
        find: (text) => {
          if (!text.endsWith("$")) return null;
          for (const { at, end, tex: said } of equationsIn(text)) {
            if (end === text.length) return { index: at, text: text.slice(at), data: { said } };
          }
          return null;
        },
        handler: ({ state: { tr }, range: { from, to }, match }) => {
          tr.replaceWith(from, to, type.create({ tex: String(match["data"]?.["said"]) }));
          return undefined;
        },
      }),
    ];
  },
});

const EquationBlock = Block.create({
  name: asBlock,
  group: "block",
  atom: true,
  addAttributes: () => ({ tex }),
  extendNodeSchema: ({ name }) => (name === asBlock ? { leafText: texIn } : {}),
  parseHTML: () => [{ tag: `div[${equationAttribute}]` }],
  renderHTML: ({ node }) => ["div", { [equationAttribute]: texIn(node) }, `$$${texIn(node)}$$`],
  markdownTokenName: asBlock,
  markdownTokenizer: {
    name: asBlock,
    level: "block",
    start: (text) => {
      const found = /\n(?= {0,3}\$\$)/.exec(text);
      return found ? found.index + 1 : -1;
    },
    tokenize: (text) => {
      const found = blockAtStart(text);
      return found
        ? { type: asBlock, raw: text.slice(0, found.end), text: found.tex, tokens: [] }
        : undefined;
    },
  },
  parseMarkdown: ({ text = "" }, helpers) => helpers.createNode(asBlock, { tex: text }),
  renderMarkdown: ({ attrs }) => {
    // Two of them would end it.
    const lines = String(attrs?.["tex"] ?? "").replaceAll(/\\[^]|\$/g, (sign) =>
      sign === "$" ? "\\$" : sign,
    );
    return `$$\n${lines.trim()}\n$$`;
  },
});

export const equationKinds = [Equation, EquationBlock];

/** What an equation says, in a line or by itself; null for a node that is none. */
export const equationIn = (node: Node): string | null =>
  node.type.name === inLine || node.type.name === asBlock ? texIn(node) : null;

/** The same for one in a line as JSON. */
export const equationOf = (type: string | undefined, attrs: Record<string, unknown> = {}) =>
  type === inLine ? String(attrs["tex"] ?? "") : null;

export const equationNode = ({ nodes }: Schema, said: string): Node =>
  nodes[inLine]!.create({ tex: said });
export const equationBlockNode = ({ nodes }: Schema, said: string): Node =>
  nodes[asBlock]!.create({ tex: said });
