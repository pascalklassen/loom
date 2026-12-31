// A simple table: rows of cells that hold lines of text. The names of the kinds,
// and `tableRole`, are the ones prosemirror-tables goes by, which the editor uses
// to move and select in it.

import {
  type JSONContent,
  type MarkdownParseHelpers,
  type MarkdownToken,
  Node,
  type NodeConfig,
} from "@tiptap/core";
import { breaksInCell } from "./line-break.ts";

const roles: Record<string, string> = {
  table: "table",
  tableRow: "row",
  tableHeader: "header_cell",
  tableCell: "cell",
};

const Table = Node.create({
  name: "table",
  group: "block",
  content: "tableRow+",
  isolating: true,
  extendNodeSchema: ({ name }) => (name in roles ? { tableRole: roles[name] } : {}),
  parseHTML: () => [{ tag: "table" }],
  renderHTML: () => ["table", ["tbody", 0]],
  renderMarkdown: ({ content: rows = [] }, { renderChildren }) => {
    const lines = inColumns(rows, (inside) =>
      renderChildren(breaksInCell(inside), "<br>").replaceAll("|", "\\|").replaceAll("\n", " "),
    );
    const [first = [], ...others] = lines;
    // Markdown has a table start with its headings; one without them gets empty ones.
    const headed = rows[0]?.content?.every(({ type }) => type === "tableHeader");
    const written = [
      headed ? headings(first) : first.map(() => ""),
      first.map(() => "---"),
      ...(headed ? others : lines),
    ];
    return written.map((cells) => `| ${cells.join(" | ")} |`).join("\n");
  },
  parseMarkdown: (token, helpers) => {
    const { header, rows } = token as MarkdownTable;
    const row = (kind: string, cells: MarkdownCell[]) =>
      helpers.createNode(
        "tableRow",
        {},
        cells.map(({ tokens }) => helpers.createNode(kind, {}, linesIn(tokens, helpers))),
      );
    return helpers.createNode("table", {}, [
      ...(header.some(({ text }) => text !== "") ? [row("tableHeader", header)] : []),
      ...rows.map((cells) => row("tableCell", cells)),
    ]);
  },
});

/** Headings nobody has written in yet, so that they aren't taken for none. */
const headings = ([first = "", ...others]: string[]): string[] =>
  first === "" && others.every((each) => each === "") ? ["&nbsp;", ...others] : [first, ...others];

/** A table as the parser of Markdown has it. */
interface MarkdownTable extends MarkdownToken {
  header: MarkdownCell[];
  rows: MarkdownCell[][];
}
interface MarkdownCell {
  text: string;
  tokens: MarkdownToken[];
}

/** The lines of a cell: "<br>" goes to the next one, "<br/>" is a break in one. */
function linesIn(tokens: MarkdownToken[], { parseChildren }: MarkdownParseHelpers): JSONContent[] {
  const lines: MarkdownToken[][] = [[]];
  for (const token of tokens) {
    if (/^<br *>$/i.test(token.raw ?? "")) lines.push([]);
    else lines.at(-1)!.push(token);
  }
  return parseChildren(lines.map((line) => ({ type: "paragraph", tokens: line })));
}

/** Each row's texts, a cell that goes over several columns or rows in the first of them. */
function inColumns(rows: JSONContent[], textOf: (cell: JSONContent[]) => string): string[][] {
  const lines: string[][] = rows.map(() => []);
  for (const [at, { content: cells = [] }] of rows.entries()) {
    let column = 0;
    for (const { attrs, content = [] } of cells) {
      while (lines[at]![column] !== undefined) column += 1;
      for (const line of lines.slice(at, at + (attrs?.["rowspan"] ?? 1))) {
        for (let over = 0; over < (attrs?.["colspan"] ?? 1); over += 1) line[column + over] = "";
      }
      lines[at]![column] = textOf(content);
    }
  }
  const width = Math.max(...lines.map(({ length }) => length));
  return lines.map((line) => Array.from({ length: width }, (_, column) => line[column] ?? ""));
}

const TableRow = Node.create({
  name: "tableRow",
  content: "(tableCell | tableHeader)*",
  parseHTML: () => [{ tag: "tr" }],
  renderHTML: () => ["tr", 0],
});

/** Over how many columns or rows a cell goes: one, but for a table pasted from elsewhere. */
const span = (name: "colspan" | "rowspan") => ({
  default: 1,
  validate: "number",
  parseHTML: (cell: { getAttribute: (name: string) => string | null }) =>
    Math.min(Math.max(Number.parseInt(cell.getAttribute(name) ?? "", 10) || 1, 1), 50),
  renderHTML: ({ [name]: over }: Record<string, unknown>) => (over === 1 ? {} : { [name]: over }),
});

const cell = (name: string, tag: "td" | "th"): NodeConfig => ({
  name,
  content: "paragraph+",
  isolating: true,
  addAttributes: () => ({ colspan: span("colspan"), rowspan: span("rowspan") }),
  parseHTML: () => [{ tag }],
  renderHTML: ({ HTMLAttributes }) => [tag, HTMLAttributes, 0],
});

export const tableBlocks = [
  Table,
  TableRow,
  Node.create(cell("tableHeader", "th")),
  Node.create(cell("tableCell", "td")),
];
