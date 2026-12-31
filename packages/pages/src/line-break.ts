// Another line in the same block, as Shift+Enter makes one. In Markdown it is written as
// "<br>", which every kind of block has room for: a heading and an item have one line there.

import { Extension, Node, type JSONContent } from "@tiptap/core";
import type { Node as PageNode } from "@tiptap/pm/model";

/** Says in HTML that this is one: a line break of another program starts another block. */
export const lineBreakAttribute = "data-line-break";

const aTag = /^<br\s*\/?>/i;

export const LineBreak = Node.create({
  // Tiptap's own name for it, by which its Markdown ends bold and the like before one.
  name: "hardBreak",
  group: "inline",
  inline: true,
  selectable: false,
  extendNodeSchema: ({ name }) => (name === "hardBreak" ? { leafText: () => "\n" } : {}),
  parseHTML: () => [{ tag: "br" }],
  renderHTML: () => ["br", { [lineBreakAttribute]: "" }],
  renderText: () => "\n",
  renderMarkdown: ({ attrs }) => (attrs?.["inCell"] ? "<br/>" : "<br>"),
  // Markdown's own, a backslash or two spaces at a line's end, are found without this.
  markdownTokenName: "br",
  markdownTokenizer: {
    name: "br",
    level: "inline",
    start: (text) => text.search(/<br\s*\/?>/i),
    tokenize: (text) => {
      const [raw] = aTag.exec(text) ?? [];
      return raw === undefined ? undefined : { type: "br", raw };
    },
  },
  parseMarkdown: (_token, helpers) => helpers.createNode("hardBreak"),
});

/** What a leaf of a text says where only words count: another line, or nothing. */
export const saysBreak = (node: PageNode): string => (node.type.name === "hardBreak" ? "\n" : "");

/** One that stands alone in its paragraph, which Markdown takes for a block of HTML. */
export const LineBreakAlone = Extension.create({
  name: "lineBreakAlone",
  markdownTokenName: "html",
  parseMarkdown: ({ raw = "" }, helpers) =>
    aTag.test(raw.trim()) && raw.trim().replace(aTag, "") === ""
      ? helpers.createNode("paragraph", {}, [helpers.createNode("hardBreak")])
      : [],
});

/**
 * The lines of a cell with their breaks said as "<br/>": there "<br>" goes to the cell's
 * next paragraph.
 */
export const breaksInCell = (nodes: readonly JSONContent[]): JSONContent[] =>
  nodes.map((node) =>
    node.type === "hardBreak"
      ? { ...node, attrs: { inCell: true } }
      : node.content
        ? { ...node, content: breaksInCell(node.content) }
        : node,
  );
